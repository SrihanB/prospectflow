/**
 * load-gas.js
 * Loads every src/*.gs file into ONE V8 context, the way Apps Script does: all files share
 * a single global scope. Files are concatenated into a single script so top-level
 * const/let declarations are shared, exactly as in Apps Script.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { createGasEnvironment } = require('./gas-mocks');

const SRC_DIR = path.join(__dirname, '..', 'src');

function loadGas(options) {
  const opts = options || {};
  const env = createGasEnvironment(SRC_DIR);
  const context = vm.createContext(Object.assign({}, env, { Buffer, Date, Math, JSON }));
  const files = fs.readdirSync(SRC_DIR).filter(f => f.endsWith('.gs')).sort();
  // Apps Script executes files in project order, which you don't fully control. Loading in
  // reverse proves no top-level statement depends on another file having loaded first.
  if (opts.reverse) files.reverse();
  const offsets = [];
  let source = '';
  let line = 1;
  for (const f of files) {
    const code = fs.readFileSync(path.join(SRC_DIR, f), 'utf8');
    offsets.push({ file: f, start: line });
    source += code + '\n';
    line += code.split('\n').length;
  }
  // Expose a handful of lexical (const) globals to the test runner.
  source += '\nthis.__exports = { Clock, Util, Issues, ConfigService, Table, Runs, STATUS, SHEETS, PIPELINE_SCHEMA, RAW_SYSTEM_SCHEMA, RAW_DATA_START_COL, TEMPLATE_SCHEMA, AI_BATCH_SCHEMA, DATA_ORIGIN, UserError };\n';
  try {
    vm.runInContext(source, context, { filename: 'gas-bundle.js' });
  } catch (e) {
    const m = /gas-bundle\.js:(\d+)/.exec(e.stack || '');
    if (m) {
      const n = +m[1];
      const f = offsets.filter(o => o.start <= n).pop();
      e.message += ` (at ${f.file}:${n - f.start + 1})`;
    }
    throw e;
  }
  if (opts.quiet !== false) vm.runInContext('Run_.quiet = true;', context);
  return context;
}

/** Maps a bundle line number in a stack trace back to file:line. */
function describeError(e) {
  return (e && e.stack) ? e.stack.split('\n').slice(0, 4).join('\n') : String(e);
}

module.exports = { loadGas, describeError, SRC_DIR };
