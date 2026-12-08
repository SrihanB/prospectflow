/**
 * Table.gs
 * Thin repository over a sheet with a header row.
 *
 * Design decisions:
 *  - Columns are located by HEADER TEXT, not position, so users can reorder or add columns.
 *  - One bulk read per table (getValues on the whole data range). Apps Script calls are slow
 *    (tens of ms each); reading cell-by-cell would not scale past a few hundred rows.
 *  - Writes are buffered. commit() writes only the application cells that actually changed,
 *    grouped into rectangles, so a run that changes 3 rows does not rewrite 3,000, and
 *    user formulas, user-added columns and cells edited by a user during a run are never
 *    overwritten. (A user editing the very same cell during a run can still lose that edit.)
 */

/**
 * Grows a sheet so that (rows x cols) fits. Apps Script throws when a range exceeds the
 * sheet's current grid (new sheets are 1000 rows x 26 columns), so every bulk write that
 * can extend the grid goes through here.
 */
function ensureSheetSize_(sheet, rows, cols) {
  const maxRows = sheet.getMaxRows();
  if (rows > maxRows) sheet.insertRowsAfter(maxRows, rows - maxRows);
  const maxCols = sheet.getMaxColumns();
  if (cols > maxCols) sheet.insertColumnsAfter(maxCols, cols - maxCols);
}

const Table = {
  /**
   * @param {Sheet} sheet
   * @param {Array} schema [[key, header], ...]
   * @param {Object=} opts {requireAll: boolean (default true)}
   */
  open: function (sheet, schema, opts) {
    return new TableInstance_(sheet, schema, opts || {});
  },
};

function TableInstance_(sheet, schema, opts) {
  this.sheet = sheet;
  this.schema = schema;
  this.requireAll = opts.requireAll !== false;
  this._records = null;
  this._dirty = [];
  this._pending = [];
  this._readHeader();
}

TableInstance_.prototype._readHeader = function () {
  const lastCol = Math.max(this.sheet.getLastColumn(), 1);
  const header = this.sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) { return Util.str(h); });
  this.width = lastCol;
  this.headers = header;
  this.colIndexByKey = {};
  const missing = [];
  const self = this;
  this.schema.forEach(function (col) {
    const idx = header.indexOf(col[1]);
    if (idx === -1) missing.push(col[1]); else self.colIndexByKey[col[0]] = idx;
  });
  if (missing.length && this.requireAll) {
    throw new UserError('Sheet "' + this.sheet.getName() + '" is missing column(s): ' + missing.join(', ') +
      '. Run ProspectFlow > Setup > Initialize Workspace to repair headers.');
  }
};

/** Returns 1-based column number for a schema key (or -1). */
TableInstance_.prototype.columnOf = function (key) {
  const idx = this.colIndexByKey[key];
  return idx === undefined ? -1 : idx + 1;
};

TableInstance_.prototype.records = function () {
  if (this._records) return this._records;
  const lastRow = this.sheet.getLastRow();
  const out = [];
  if (lastRow >= 2) {
    const values = this.sheet.getRange(2, 1, lastRow - 1, this.width).getValues();
    for (let i = 0; i < values.length; i++) out.push(this._toRecord(values[i], i + 2));
  }
  this._records = out;
  return out;
};

TableInstance_.prototype._toRecord = function (rowValues, rowNumber) {
  const rec = {};
  const self = this;
  this.schema.forEach(function (col) {
    const idx = self.colIndexByKey[col[0]];
    const v = idx === undefined ? '' : rowValues[idx];
    rec[col[0]] = (v === null || v === undefined) ? '' : v;
  });
  // Bookkeeping fields are non-enumerable so they never leak into JSON or comparisons.
  Object.defineProperty(rec, '_row', { value: rowNumber, writable: true, enumerable: false });
  Object.defineProperty(rec, '_values', { value: rowValues.slice(), writable: true, enumerable: false });
  return rec;
};

/** Value of any column by header text (used for Raw Imports, whose data columns are dynamic). */
TableInstance_.prototype.valueByHeader = function (rec, header) {
  const idx = this.headers.indexOf(header);
  return idx === -1 ? '' : rec._values[idx];
};

/** True when every non-system cell in the row is blank. */
TableInstance_.prototype.isBlankRow = function (rec, fromCol) {
  const start = (fromCol || 1) - 1;
  for (let i = start; i < rec._values.length; i++) {
    if (!Util.isBlank(rec._values[i])) return false;
  }
  return true;
};

TableInstance_.prototype.update = function (rec, changes) {
  const self = this;
  Object.keys(changes).forEach(function (k) {
    if (self.colIndexByKey[k] === undefined) return;
    rec[k] = changes[k];
  });
  if (this._dirty.indexOf(rec) === -1) this._dirty.push(rec);
  return rec;
};

/** Marks a record whose fields were mutated directly (e.g. by a pure transition function). */
TableInstance_.prototype.markDirty = function (rec) {
  if (this._dirty.indexOf(rec) === -1) this._dirty.push(rec);
};

/** Queues new rows. Returns the record objects (row numbers assigned on commit). */
TableInstance_.prototype.append = function (objs) {
  const self = this;
  return objs.map(function (o) {
    const rec = {};
    self.schema.forEach(function (col) { rec[col[0]] = o[col[0]] === undefined ? '' : o[col[0]]; });
    Object.defineProperty(rec, '_row', { value: null, writable: true, enumerable: false });
    Object.defineProperty(rec, '_values', { value: new Array(self.width).fill(''), writable: true, enumerable: false });
    self._pending.push(rec);
    if (self._records) self._records.push(rec);
    return rec;
  });
};

TableInstance_.prototype._toRow = function (rec) {
  const row = rec._values.slice();
  while (row.length < this.width) row.push('');
  const self = this;
  this.schema.forEach(function (col) {
    const idx = self.colIndexByKey[col[0]];
    if (idx === undefined) return;
    const v = rec[col[0]];
    row[idx] = cellSafe_((v === null || v === undefined) ? '' : v);
  });
  return row;
};

/**
 * Formula-injection guard. Text that starts with = + - @ would be interpreted by Sheets as
 * a formula (e.g. an AI response or imported field containing =IMPORTXML(...) could call
 * out to the internet). A leading apostrophe forces Sheets to store it as plain text.
 */
function cellSafe_(v) {
  if (typeof v === 'string' && /^[=+\-@]/.test(v)) return "'" + v;
  if (Array.isArray(v) || (v && typeof v === 'object' && !(v instanceof Date))) return Util.safeJson(v);
  return v;
}

/** True when a value read from the sheet and an in-memory value are the same cell content. */
function sameCell_(a, b) {
  if (a instanceof Date || b instanceof Date) {
    return a instanceof Date && b instanceof Date && a.getTime() === b.getTime();
  }
  const na = (a === null || a === undefined) ? '' : a;
  const nb = (b === null || b === undefined) ? '' : b;
  return na === nb || (typeof na !== typeof nb && String(na) === String(nb));
}

/** Schema cells of an existing row whose value changed since it was read: [{idx, value}]. */
TableInstance_.prototype._changedCells = function (rec) {
  const out = [];
  const self = this;
  this.schema.forEach(function (col) {
    const idx = self.colIndexByKey[col[0]];
    if (idx === undefined) return;
    if (!sameCell_(rec._values[idx], rec[col[0]])) out.push({ idx: idx, value: rec[col[0]] });
  });
  return out.sort(function (a, b) { return a.idx - b.idx; });
};

/**
 * Writes ONLY the application cells that changed (grouped into rectangles: consecutive rows
 * with the same changed columns, split into contiguous column runs), then appends new rows in
 * one block. Untouched cells - user formulas, user columns, cells a user edited while the run
 * was in progress - are never rewritten. Returns rows written.
 */
TableInstance_.prototype.commit = function () {
  let written = 0;
  const self = this;
  const changes = this._dirty.filter(function (r) { return r._row; })
    .sort(function (a, b) { return a._row - b._row; })
    .map(function (r) { return { rec: r, cells: self._changedCells(r) }; })
    .filter(function (c) { return c.cells.length; });
  const sig = function (c) { return c.cells.map(function (x) { return x.idx; }).join(','); };
  let i = 0;
  while (i < changes.length) {
    let j = i;
    while (j + 1 < changes.length && changes[j + 1].rec._row === changes[j].rec._row + 1 && sig(changes[j + 1]) === sig(changes[i])) j++;
    const group = changes.slice(i, j + 1);
    const idxs = group[0].cells.map(function (x) { return x.idx; });
    let k = 0;
    while (k < idxs.length) {
      let m = k;
      while (m + 1 < idxs.length && idxs[m + 1] === idxs[m] + 1) m++;
      const block = group.map(function (g) {
        return g.cells.slice(k, m + 1).map(function (x) { return cellSafe_(x.value === null || x.value === undefined ? '' : x.value); });
      });
      this.sheet.getRange(group[0].rec._row, idxs[k] + 1, block.length, m - k + 1).setValues(block);
      k = m + 1;
    }
    group.forEach(function (g) { g.cells.forEach(function (x) { g.rec._values[x.idx] = x.value; }); });
    written += group.length;
    i = j + 1;
  }
  if (this._pending.length) {
    const start = this.sheet.getLastRow() + 1;
    const rows = this._pending.map(function (r) { return self._toRow(r); });
    ensureSheetSize_(this.sheet, start + rows.length - 1, this.width);
    this.sheet.getRange(start, 1, rows.length, this.width).setValues(rows);
    this._pending.forEach(function (r, k2) { r._row = start + k2; r._values = rows[k2]; });
    written += rows.length;
  }
  this._dirty = [];
  this._pending = [];
  return written;
};
