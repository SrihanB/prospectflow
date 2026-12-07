/**
 * Table.gs
 * Thin repository over a sheet with a header row.
 *
 * Design decisions:
 *  - Columns are located by HEADER TEXT, not position, so users can reorder or add columns.
 *  - One bulk read per table (getValues on the whole data range). Apps Script calls are slow
 *    (tens of ms each); reading cell-by-cell would not scale past a few hundred rows.
 *  - Writes are buffered. commit() writes only dirty rows, grouped into contiguous blocks,
 *    so a run that changes 3 rows does not rewrite 3,000 - and user edits to untouched rows
 *    made during a run are never clobbered.
 *  - Columns not in the schema (user-added) are preserved because rows are written back
 *    from their original value arrays.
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

/** Writes dirty rows (contiguous blocks) then appended rows (one block). Returns rows written. */
TableInstance_.prototype.commit = function () {
  let written = 0;
  const self = this;
  const dirty = this._dirty.filter(function (r) { return r._row; }).sort(function (a, b) { return a._row - b._row; });
  let i = 0;
  while (i < dirty.length) {
    let j = i;
    while (j + 1 < dirty.length && dirty[j + 1]._row === dirty[j]._row + 1) j++;
    const block = dirty.slice(i, j + 1).map(function (r) { return self._toRow(r); });
    this.sheet.getRange(dirty[i]._row, 1, block.length, this.width).setValues(block);
    dirty.slice(i, j + 1).forEach(function (r, k) { r._values = block[k]; });
    written += block.length;
    i = j + 1;
  }
  if (this._pending.length) {
    const start = this.sheet.getLastRow() + 1;
    const rows = this._pending.map(function (r) { return self._toRow(r); });
    ensureSheetSize_(this.sheet, start + rows.length - 1, this.width);
    this.sheet.getRange(start, 1, rows.length, this.width).setValues(rows);
    this._pending.forEach(function (r, k) { r._row = start + k; r._values = rows[k]; });
    written += rows.length;
  }
  this._dirty = [];
  this._pending = [];
  return written;
};
