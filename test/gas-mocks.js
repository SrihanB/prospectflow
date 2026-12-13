/**
 * gas-mocks.js
 * In-memory fakes of the Google Apps Script services ProspectFlow uses, so the exact same
 * .gs source files can be executed and tested in Node.
 *
 * The fakes are deliberately STRICT where real Apps Script is strict:
 *  - setValues() throws if the array shape does not match the range,
 *  - ranges outside the sheet's max rows/columns throw (new sheets are 1000 x 26),
 *  - cells over 50,000 characters throw,
 *  - only an allow-list of real formatting method names exists, so a typo such as
 *    setFontWieght() fails here instead of only failing in Google,
 *  - documented SIDE EFFECTS are reproduced, not just method names: insertCheckboxes()
 *    sets every cell to false; strings starting with "=" become formulas (getValues returns
 *    the computed value, getFormulas the formula); flush/lock ordering is recorded.
 */
'use strict';

const fs = require('fs');
const path = require('path');

const RANGE_FORMAT_METHODS = [
  'setBackground', 'setBackgrounds', 'setFontColor', 'setFontColors', 'setFontWeight', 'setFontWeights',
  'setFontSize', 'setFontFamily', 'setFontStyle', 'setFontLine', 'setHorizontalAlignment',
  'setVerticalAlignment', 'setWrap', 'setWrapStrategy', 'setBorder', 'setNumberFormat', 'setNumberFormats',
  'merge', 'mergeAcross', 'breakApart', 'setNote', 'clearDataValidations', 'clearFormat', 'clearNote',
  'activate', 'shiftColumnGroupDepth', 'collapseGroups', 'expandGroups', 'setTextRotation',
];
const SHEET_FORMAT_METHODS = [
  'setFrozenRows', 'setFrozenColumns', 'setColumnWidth', 'setColumnWidths', 'setRowHeight', 'setRowHeights',
  'hideColumns', 'showColumns', 'setTabColor', 'setHiddenGridlines', 'autoResizeColumns', 'clearFormats',
  'clearConditionalFormatRules', 'activate', 'setRowHeightsForced',
];

function colToLetters(n) {
  let s = '';
  while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
  return s;
}
function lettersToCol(l) {
  let n = 0;
  for (const ch of l.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n;
}

function checkCellValue(v, where) {
  if (v === undefined) throw new Error('Mock: undefined cell value at ' + where);
  if (v !== null && typeof v === 'object' && !(v instanceof Date)) {
    throw new Error('Mock: object/array cell value at ' + where + ': ' + JSON.stringify(v).slice(0, 80));
  }
  if (typeof v === 'string' && v.length > 50000) throw new Error('Mock: cell exceeds 50000 characters at ' + where);
  if (typeof v === 'number' && !isFinite(v)) throw new Error('Mock: non-finite number at ' + where);
}

class FakeRange {
  constructor(sheet, row, col, numRows, numCols) {
    if (!(row >= 1 && col >= 1 && numRows >= 1 && numCols >= 1)) {
      throw new Error(`Mock: invalid range ${row},${col},${numRows},${numCols} on ${sheet.name}`);
    }
    if (row + numRows - 1 > sheet.maxRows || col + numCols - 1 > sheet.maxCols) {
      throw new Error(`Mock: range ${colToLetters(col)}${row}:${colToLetters(col + numCols - 1)}${row + numRows - 1} ` +
        `is outside the dimensions of sheet "${sheet.name}" (${sheet.maxRows}x${sheet.maxCols})`);
    }
    Object.assign(this, { sheet, row, col, numRows, numCols });
    for (const m of RANGE_FORMAT_METHODS) this[m] = () => this;
  }
  getRow() { return this.row; }
  getColumn() { return this.col; }
  getNumRows() { return this.numRows; }
  getNumColumns() { return this.numCols; }
  getLastRow() { return this.row + this.numRows - 1; }
  getSheet() { return this.sheet; }
  getA1Notation() {
    const a = colToLetters(this.col) + this.row;
    return this.numRows === 1 && this.numCols === 1 ? a : a + ':' + colToLetters(this.col + this.numCols - 1) + (this.row + this.numRows - 1);
  }
  getValues() {
    const out = [];
    for (let r = 0; r < this.numRows; r++) {
      const row = [];
      for (let c = 0; c < this.numCols; c++) row.push(this.sheet._get(this.row + r, this.col + c));
      out.push(row);
    }
    return out;
  }
  getDisplayValues() { return this.getValues().map(r => r.map(v => (v instanceof Date ? v.toISOString() : String(v)))); }
  getValue() { return this.sheet._get(this.row, this.col); }
  setValues(values) {
    if (!Array.isArray(values) || values.length !== this.numRows) {
      throw new Error(`Mock: setValues row count ${values && values.length} != range rows ${this.numRows} (${this.getA1Notation()})`);
    }
    values.forEach((row, r) => {
      if (!Array.isArray(row) || row.length !== this.numCols) {
        throw new Error(`Mock: setValues column count ${row && row.length} != range columns ${this.numCols} (${this.getA1Notation()})`);
      }
      row.forEach((v, c) => {
        checkCellValue(v, `${this.sheet.name}!${colToLetters(this.col + c)}${this.row + r}`);
        this.sheet._write(this.row + r, this.col + c, v);
      });
    });
    return this;
  }
  setValue(v) {
    checkCellValue(v, `${this.sheet.name}!${this.getA1Notation()}`);
    for (let r = 0; r < this.numRows; r++) for (let c = 0; c < this.numCols; c++) this.sheet._write(this.row + r, this.col + c, v);
    return this;
  }
  getFormulas() {
    const out = [];
    for (let r = 0; r < this.numRows; r++) {
      const row = [];
      for (let c = 0; c < this.numCols; c++) row.push(this.sheet.formulas[(this.row + r) + ',' + (this.col + c)] || '');
      out.push(row);
    }
    return out;
  }
  setFormula(f) { return this.setValue(f); }
  setFormulas(f) { return this.setValues(f); }
  clearContent() { return this.setValue(''); }
  clear() { this.sheet.validations = this.sheet.validations.filter(v => v.range !== this.getA1Notation()); return this.setValue(''); }
  setDataValidation(rule) { this.sheet.validations.push({ range: this.getA1Notation(), rule }); return this; }
  // Google: "Sets the value of all cells in the range to false."
  insertCheckboxes() {
    for (let r = 0; r < this.numRows; r++) for (let c = 0; c < this.numCols; c++) this.sheet._write(this.row + r, this.col + c, false);
    this.sheet.validations.push({ range: this.getA1Notation(), rule: { kind: 'checkbox' } });
    return this;
  }
}

class FakeChartBuilder {
  constructor(sheet) { this.sheet = sheet; this.spec = { ranges: [], options: {} }; }
  setChartType(t) { this.spec.type = t; return this; }
  addRange(r) { this.spec.ranges.push(r.getA1Notation()); return this; }
  setPosition(row, col, ox, oy) { this.spec.position = [row, col, ox, oy]; return this; }
  setOption(k, v) { this.spec.options[k] = v; return this; }
  setTransposeRowsAndColumns(b) { this.spec.transpose = b; return this; }
  build() { return { spec: this.spec, getId: () => 'chart' }; }
}

class FakeSheet {
  constructor(ss, name, id) {
    Object.assign(this, { ss, name, id, maxRows: 1000, maxCols: 26, data: [], hidden: false, charts: [],
      validations: [], conditionalRules: [], frozenRows: 0, formulas: {} });
    for (const m of SHEET_FORMAT_METHODS) if (!this[m]) this[m] = () => this;
  }
  _get(r, c) { const row = this.data[r - 1]; const v = row ? row[c - 1] : undefined; return v === undefined ? '' : v; }
  _set(r, c, v) { while (this.data.length < r) this.data.push([]); this.data[r - 1][c - 1] = v; }
  /** Write as Sheets does: "'text" is stored as text; "=..." becomes a formula. */
  _write(r, c, v) {
    const key = r + ',' + c;
    delete this.formulas[key];
    if (typeof v === 'string' && v.charAt(0) === "'") { this._set(r, c, v.slice(1)); return; }
    if (typeof v === 'string' && v.charAt(0) === '=') { this.formulas[key] = v; this._set(r, c, 'COMPUTED:' + v); return; }
    this._set(r, c, v === null ? '' : v);
  }
  getName() { return this.name; }
  setName(n) { this.name = n; return this; }
  getSheetId() { return this.id; }
  getParent() { return this.ss; }
  getMaxRows() { return this.maxRows; }
  getMaxColumns() { return this.maxCols; }
  insertRowsAfter(after, n) { this.maxRows += n; this.data.splice(after, 0, ...Array.from({ length: Math.min(n, Math.max(0, this.data.length - after)) }, () => [])); return this; }
  insertColumnsAfter(after, n) { this.maxCols += n; return this; }
  deleteRows(start, n) {
    this.data.splice(start - 1, n); this.maxRows -= n;
    const f = {};
    Object.keys(this.formulas).forEach(k => { const [r, c] = k.split(',').map(Number); if (r < start) f[k] = this.formulas[k]; else if (r >= start + n) f[(r - n) + ',' + c] = this.formulas[k]; });
    this.formulas = f;
    return this;
  }
  getLastRow() {
    for (let r = this.data.length; r >= 1; r--) {
      const row = this.data[r - 1] || [];
      if (row.some(v => v !== '' && v !== undefined && v !== null)) return r;
    }
    return 0;
  }
  getLastColumn() {
    let max = 0;
    this.data.forEach(row => row.forEach((v, i) => { if (v !== '' && v !== undefined && v !== null) max = Math.max(max, i + 1); }));
    return max;
  }
  getRange(a, b, c, d) {
    if (typeof a === 'string') {
      const m = /^([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?$/.exec(a);
      if (!m) throw new Error('Mock: unsupported A1 notation ' + a);
      const c1 = lettersToCol(m[1]), r1 = +m[2];
      const c2 = m[3] ? lettersToCol(m[3]) : c1, r2 = m[4] ? +m[4] : r1;
      return new FakeRange(this, r1, c1, r2 - r1 + 1, c2 - c1 + 1);
    }
    return new FakeRange(this, a, b, c === undefined ? 1 : c, d === undefined ? 1 : d);
  }
  getDataRange() { return new FakeRange(this, 1, 1, Math.max(1, this.getLastRow()), Math.max(1, this.getLastColumn())); }
  appendRow(values) {
    const r = this.getLastRow() + 1;
    if (r > this.maxRows) this.maxRows = r;
    if (values.length > this.maxCols) this.maxCols = values.length;
    values.forEach((v, i) => this._set(r, i + 1, v));
    return this;
  }
  clear() { this.data = []; this.validations = []; this.formulas = {}; return this; }
  clearContents() { this.data = []; this.formulas = {}; return this; }
  hideSheet() { this.hidden = true; return this; }
  showSheet() { this.hidden = false; return this; }
  isSheetHidden() { return this.hidden; }
  getCharts() { return this.charts.slice(); }
  newChart() { return new FakeChartBuilder(this); }
  insertChart(ch) { this.charts.push(ch); }
  removeChart(ch) { this.charts = this.charts.filter(c => c !== ch); }
  setConditionalFormatRules(rules) { this.conditionalRules = rules; return this; }
  getConditionalFormatRules() { return this.conditionalRules.slice(); }
  setFrozenRows(n) { this.frozenRows = n; return this; }
  getFrozenRows() { return this.frozenRows; }
}

class FakeSpreadsheet {
  constructor() {
    this.sheets = [];
    this.nextId = 1;
    this.toasts = [];
    this.activeRange = null;
    this.insertSheet('Sheet1');
    this.active = this.sheets[0];
  }
  getId() { return 'fake-spreadsheet'; }
  getName() { return 'ProspectFlow (test)'; }
  getSpreadsheetTimeZone() { return 'UTC'; }
  getSheets() { return this.sheets.slice(); }
  getSheetByName(n) { return this.sheets.find(s => s.name === n) || null; }
  insertSheet(name, index) {
    if (this.getSheetByName(name)) throw new Error(`Mock: A sheet with the name "${name}" already exists.`);
    const s = new FakeSheet(this, name, this.nextId++);
    if (index === undefined || index >= this.sheets.length) this.sheets.push(s); else this.sheets.splice(index, 0, s);
    return s;
  }
  deleteSheet(s) {
    if (this.sheets.length === 1) throw new Error('Mock: cannot delete the only sheet');
    this.sheets = this.sheets.filter(x => x !== s);
  }
  setActiveSheet(s) { this.active = s; return s; }
  getActiveSheet() { return this.active; }
  moveActiveSheet(pos) { const s = this.active; this.sheets = this.sheets.filter(x => x !== s); this.sheets.splice(pos - 1, 0, s); }
  getActiveRange() { return this.activeRange; }
  toast(msg, title) { this.toasts.push({ msg, title }); }
}

function makeBuilder(kind) {
  const b = { kind, calls: [] };
  const chain = (name) => (...args) => { b.calls.push([name, ...args]); return b; };
  ['requireValueInList', 'setAllowInvalid', 'setHelpText', 'requireCheckbox', 'requireNumberBetween',
    'whenTextEqualTo', 'whenFormulaSatisfied', 'whenTextContains', 'whenCellEmpty', 'whenCellNotEmpty',
    'setBackground', 'setFontColor', 'setBold', 'setRanges'].forEach(n => { b[n] = chain(n); });
  b.build = () => ({ kind, calls: b.calls.slice() });
  return b;
}

function createUi(state) {
  const ButtonSet = { OK: 'OK', OK_CANCEL: 'OK_CANCEL', YES_NO: 'YES_NO', YES_NO_CANCEL: 'YES_NO_CANCEL' };
  const Button = { OK: 'ok', CANCEL: 'cancel', YES: 'yes', NO: 'no', CLOSE: 'close' };
  const menu = () => {
    const m = { items: [] };
    m.addItem = (label, fn) => { m.items.push([label, fn]); return m; };
    m.addSeparator = () => { m.items.push(['---']); return m; };
    m.addSubMenu = (sub) => { m.items.push(['sub', sub]); return m; };
    m.addToUi = () => { state.menus.push(m); };
    return m;
  };
  return {
    ButtonSet, Button,
    alert: (...args) => { state.alerts.push(args); return state.nextAlertResponse || Button.YES; },
    prompt: (...args) => { state.prompts.push(args); return { getResponseText: () => state.nextPromptText || '', getSelectedButton: () => Button.OK }; },
    showModalDialog: (html, title) => { state.dialogs.push({ title, html: html.getContent() }); },
    showModelessDialog: (html, title) => { state.dialogs.push({ title, html: html.getContent() }); },
    showSidebar: (html) => { state.dialogs.push({ title: 'sidebar', html: html.getContent() }); },
    createMenu: () => menu(),
  };
}

function htmlOutput(content) {
  const o = { content, title: '' };
  o.getContent = () => o.content;
  o.setWidth = () => o; o.setHeight = () => o; o.setTitle = (t) => { o.title = t; return o; };
  o.setSandboxMode = () => o;
  return o;
}

function pad(n, w) { return String(n).padStart(w || 2, '0'); }
function formatDate(date, tz, pattern) {
  const d = new Date(date.getTime());
  const map = {
    yyyy: d.getUTCFullYear(), MM: pad(d.getUTCMonth() + 1), dd: pad(d.getUTCDate()),
    HH: pad(d.getUTCHours()), mm: pad(d.getUTCMinutes()), ss: pad(d.getUTCSeconds()),
    MMM: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()],
    d: d.getUTCDate(),
  };
  return pattern.replace(/yyyy|MMM|MM|dd|HH|mm|ss|d/g, t => String(map[t]));
}

/**
 * Builds a fresh global environment.
 * @param {string} srcDir directory containing .html files (for HtmlService)
 */
function createGasEnvironment(srcDir) {
  const ss = new FakeSpreadsheet();
  const state = { alerts: [], prompts: [], dialogs: [], menus: [], drafts: [], nextAlertResponse: null,
    nextPromptText: null, gmailFailFor: new Set(), gmailFailAfterCreateFor: new Set(), onGmailCreate: null, events: [] };
  const ui = createUi(state);

  const SpreadsheetApp = {
    getActiveSpreadsheet: () => ss,
    getActive: () => ss,
    getUi: () => ui,
    flush: () => { state.events.push('flush'); },
    newDataValidation: () => makeBuilder('validation'),
    newConditionalFormatRule: () => makeBuilder('cf'),
    BorderStyle: { SOLID: 'SOLID', SOLID_MEDIUM: 'SOLID_MEDIUM', SOLID_THICK: 'SOLID_THICK', DOTTED: 'DOTTED' },
    WrapStrategy: { WRAP: 'WRAP', CLIP: 'CLIP', OVERFLOW: 'OVERFLOW' },
  };

  const Utilities = {
    formatDate,
    Charset: { UTF_8: 'UTF_8', US_ASCII: 'US_ASCII' },
    DigestAlgorithm: { SHA_256: 'SHA_256', MD5: 'MD5' },
    // Like Apps Script: returns an array of SIGNED bytes (-128..127).
    computeDigest: (alg, value) => {
      if (alg !== 'SHA_256') throw new Error('Mock: unsupported digest ' + alg);
      return Array.from(require('crypto').createHash('sha256').update(String(value), 'utf8').digest()).map(b => (b > 127 ? b - 256 : b));
    },
    base64Encode: (s) => Buffer.from(typeof s === 'string' ? s : Buffer.from(s)).toString('base64'),
    base64EncodeWebSafe: (s) => Buffer.from(typeof s === 'string' ? s : Buffer.from(s)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_'),
    getUuid: () => require('crypto').randomUUID(),
    sleep: () => {},
  };

  let draftSeq = 0;
  const Gmail = {
    Users: {
      Drafts: {
        create: (resource, userId) => {
          if (userId !== 'me') throw new Error('Mock Gmail: userId must be "me"');
          if (!resource || !resource.message || typeof resource.message.raw !== 'string') {
            throw new Error('Mock Gmail: resource.message.raw is required');
          }
          if (/[+/=]/.test(resource.message.raw.replace(/=+$/, ''))) throw new Error('Mock Gmail: raw must be base64url');
          const mime = Buffer.from(resource.message.raw.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
          const to = (/^To: (.*)$/m.exec(mime) || [])[1] || '';
          if (state.onGmailCreate) state.onGmailCreate(to);
          if (state.gmailFailFor.has(to)) throw new Error('Mock Gmail: simulated API failure for ' + to);
          draftSeq++;
          const draft = { id: 'r-mock-' + draftSeq, message: { id: 'msg-mock-' + draftSeq, threadId: 't-' + draftSeq } };
          state.drafts.push({ draft, mime, to });
          // The draft now exists in Gmail, but the caller never learns about it (lost response).
          if (state.gmailFailAfterCreateFor.has(to)) throw new Error('Mock Gmail: response lost after draft was created for ' + to);
          return draft;
        },
      },
    },
  };

  const env = {
    SpreadsheetApp,
    Utilities,
    Gmail,
    Session: { getScriptTimeZone: () => 'UTC' },
    LockService: { getDocumentLock: () => ({ tryLock: () => { state.events.push('lock'); return true; }, waitLock: () => {}, releaseLock: () => { state.events.push('release'); } }) },
    Charts: { ChartType: { BAR: 'BAR', COLUMN: 'COLUMN', PIE: 'PIE', LINE: 'LINE' } },
    HtmlService: {
      createHtmlOutputFromFile: (name) => htmlOutput(fs.readFileSync(path.join(srcDir, name + '.html'), 'utf8')),
      createHtmlOutput: (s) => htmlOutput(s || ''),
      SandboxMode: { IFRAME: 'IFRAME' },
    },
    console,
    __state: state,
    __ss: ss,
  };
  return env;
}

module.exports = { createGasEnvironment, colToLetters };
