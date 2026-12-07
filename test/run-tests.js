#!/usr/bin/env node
/**
 * run-tests.js - runs the in-sheet unit suite (src/Tests.gs) and the integration suite.
 * Usage: npm test          (or: node test/run-tests.js --verbose)
 */
'use strict';

const vm = require('vm');
const { loadGas } = require('./load-gas');
const { tests: integrationTests } = require('./integration.test');

const verbose = process.argv.includes('--verbose');
let failed = 0;
let passed = 0;
const t0 = Date.now();

// 0. Load-order independence: every file must load whatever order Apps Script uses.
try {
  const rev = loadGas({ reverse: true });
  vm.runInContext('initializeWorkspace_(SpreadsheetApp.getActiveSpreadsheet())', rev);
  passed++;
  console.log('\nLoad order\n  ✓ source files load and run in reverse order');
} catch (e) {
  failed++;
  console.log('\nLoad order\n  ✗ files depend on load order: ' + e.message);
}

// 1. Unit suite (identical to ProspectFlow > Run Validation Tests inside Google Sheets).
const g = loadGas();
const unit = vm.runInContext('runTestSuite_()', g);
console.log('\nUnit suite (src/Tests.gs)');
unit.results.forEach(r => {
  if (r.result === 'PASS') { passed++; if (verbose) console.log('  ✓ [' + r.suite + '] ' + r.name); }
  else { failed++; console.log('  ✗ [' + r.suite + '] ' + r.name + '\n      ' + r.message); }
});
console.log('  ' + unit.passed + ' passed, ' + unit.failed + ' failed');

// 2. Integration suite (real orchestrators against the in-memory spreadsheet).
console.log('\nIntegration suite (test/integration.test.js)');
let ip = 0, ifail = 0;
for (const t of integrationTests) {
  try {
    t.fn();
    ip++; passed++;
    if (verbose) console.log('  ✓ ' + t.name);
  } catch (e) {
    ifail++; failed++;
    console.log('  ✗ ' + t.name + '\n      ' + (e.stack || e.message).split('\n').slice(0, 6).join('\n      '));
  }
}
console.log('  ' + ip + ' passed, ' + ifail + ' failed');

console.log('\nTotal: ' + passed + ' passed, ' + failed + ' failed (' + (Date.now() - t0) + ' ms)\n');
process.exit(failed ? 1 : 0);
