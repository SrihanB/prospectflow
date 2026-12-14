/**
 * integration.test.js
 * Sheet-level tests: run the real orchestrators (exactly the functions the menu calls)
 * against the in-memory spreadsheet from gas-mocks.js.
 */
'use strict';

const assert = require('assert');
const vm = require('vm');
const { loadGas } = require('./load-gas');

const NOW = new Date('2026-03-02T15:00:00Z');

/** Fresh Apps Script environment with an initialized workspace. */
function fresh(opts) {
  const g = loadGas();
  const run = (code) => vm.runInContext(code, g);
  run(`Clock.freeze(new Date('${NOW.toISOString()}'));`);
  if (!opts || opts.init !== false) run('initializeWorkspace_(SpreadsheetApp.getActiveSpreadsheet())');
  return { g, run, ss: g.__ss, state: g.__state };
}

function pipelineRecords(ctx) {
  return ctx.run('Table.open(SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEETS.PIPELINE), PIPELINE_SCHEMA).records().map(r => Object.assign({ _row: r._row }, r))');
}
function byCompany(ctx, name) { return pipelineRecords(ctx).find(r => r.companyName === name); }
function setConfig(ctx, key, value) { ctx.run(`ConfigService.setValue(SpreadsheetApp.getActiveSpreadsheet(), '${key}', '${value}')`); }
function ss(ctx) { return 'SpreadsheetApp.getActiveSpreadsheet()'; }
/** Live draft run exactly as the menu does it: preview -> (user confirms) -> run with that plan's fingerprint. */
function liveDrafts(ctx) {
  const fp = ctx.run(`previewLiveDraftPlan_(${ss()}).fingerprint`);
  return ctx.run(`createDrafts_(${ss()}, { live: true, confirmed: true, planFingerprint: '${fp}' })`);
}
function setCell(ctx, rec, key, value) {
  const col = ctx.run(`Table.open(${ss()}.getSheetByName(SHEETS.PIPELINE), PIPELINE_SCHEMA).columnOf('${key}')`);
  ctx.ss.getSheetByName('Pipeline').getRange(rec._row, col).setValue(value);
  return col;
}

/** Runs the demo up to (and including) approval. */
function throughApproval(ctx) {
  ctx.run(`loadDemoData_(${ss()}); importProspects_(${ss()}); qualifyProspects_(${ss()}); generateAiBatch_(${ss()});`);
  ctx.run(`importAiResults_(${ss()}, buildDemoAiResponse_(Table.open(${ss()}.getSheetByName(SHEETS.PIPELINE), PIPELINE_SCHEMA).records(), latestPendingBatch_(${ss()}).batchId))`);
  ctx.run(`generateOutreach_(${ss()})`);
  const rows = pipelineRecords(ctx).filter(r => ['Qualified', 'Enriched'].includes(r.status) && r.emailBody).map(r => r._row);
  return ctx.run(`transitionRows_(${ss()}, ${JSON.stringify(rows)}, STATUS.APPROVED, 'manual')`);
}

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

// ---------------------------------------------------------------- workspace
test('initialize creates all tabs in order and is idempotent', () => {
  const ctx = fresh();
  const names1 = ctx.ss.getSheets().map(s => s.getName());
  assert.deepStrictEqual(names1, ['Start Here', 'Dashboard', 'Pipeline', 'Raw Imports', 'AI Enrichment', 'Templates', 'Config', 'Logs', 'Run History']);
  const configRows = ctx.ss.getSheetByName('Config').getLastRow();
  const templateRows = ctx.ss.getSheetByName('Templates').getLastRow();
  setConfig(ctx, 'SENDER_NAME', 'Custom Name');
  ctx.run(`initializeWorkspace_(${ss()})`);
  assert.deepStrictEqual(ctx.ss.getSheets().map(s => s.getName()), names1);
  assert.strictEqual(ctx.ss.getSheetByName('Config').getLastRow(), configRows, 'no duplicate config rows');
  assert.strictEqual(ctx.ss.getSheetByName('Templates').getLastRow(), templateRows, 'templates seeded once');
  assert.strictEqual(ctx.run(`ConfigService.load(${ss()}).SENDER_NAME`), 'Custom Name', 'user settings preserved');
  assert.ok(ctx.ss.getSheetByName('Pipeline').getLastColumn() > 26, 'pipeline grid was grown past 26 columns');
});

test('initialize refuses to overwrite data pasted into reserved Raw Imports columns', () => {
  const ctx = fresh({ init: false });
  const raw = ctx.ss.insertSheet('Raw Imports');
  raw.getRange(1, 1, 1, 2).setValues([['Company', 'Website']]);
  assert.throws(() => ctx.run(`initializeWorkspace_(${ss()})`), /columns A-D/);
});

test('invalid config is reported before any processing', () => {
  const ctx = fresh();
  setConfig(ctx, 'REVIEW_THRESHOLD', '99');
  assert.throws(() => ctx.run(`qualifyProspects_(${ss()})`), /REVIEW_THRESHOLD/);
});

// ---------------------------------------------------------------- ingestion
test('import: counts, raw rows marked, originals preserved, re-run imports nothing', () => {
  const ctx = fresh();
  ctx.run(`loadDemoData_(${ss()})`);
  const rawBefore = ctx.ss.getSheetByName('Raw Imports').getRange(2, 5, 28, 14).getValues();
  const s = ctx.run(`importProspects_(${ss()})`);
  assert.match(s.summary, /23 imported, 3 duplicates, 1 rejected, 1 skipped/);
  assert.strictEqual(pipelineRecords(ctx).length, 25);
  const raw = ctx.ss.getSheetByName('Raw Imports');
  assert.deepStrictEqual(raw.getRange(2, 5, 28, 14).getValues(), rawBefore, 'imported data columns untouched');
  const statuses = raw.getRange(2, 1, 28, 1).getValues().map(r => r[0]);
  assert.ok(statuses.every(Boolean), 'every raw row has an import status');
  const again = ctx.run(`importProspects_(${ss()})`);
  assert.strictEqual(again.outcome, 'Nothing to do');
  assert.strictEqual(pipelineRecords(ctx).length, 25);
});

test('import: rows pasted later are imported incrementally; repeats are duplicates', () => {
  const ctx = fresh();
  ctx.run(`loadDemoData_(${ss()}); importProspects_(${ss()});`);
  const raw = ctx.ss.getSheetByName('Raw Imports');
  const last = raw.getLastRow();
  raw.getRange(last + 1, 5, 2, 14).setValues([
    ['Wavelength Audio', 'https://wavelength.example', 'Consumer', 'Wavelength makes podcast editing software.', 'Toronto', 'ON', 'Canada', 14, 'Seed', 'Lena', 'Ortiz', 'Founder', 'lena@wavelength.example', 'Synthetic'],
    ['BrightLoop Analytics', 'brightloop.example', 'SaaS', '', 'New York', 'NY', 'United States', 42, 'Seed', 'Maya', 'Chen', 'CEO', 'Maya@BrightLoop.example', 'Synthetic'],
  ]);
  const s = ctx.run(`importProspects_(${ss()})`);
  assert.match(s.summary, /1 imported, 1 duplicates/);
  assert.strictEqual(byCompany(ctx, 'Wavelength Audio').prospectId, 'P-0026');
});

test('import: user-added and reordered pipeline columns survive writes', () => {
  const ctx = fresh();
  const pipe = ctx.ss.getSheetByName('Pipeline');
  const lastCol = pipe.getLastColumn();
  pipe.insertColumnsAfter(pipe.getMaxColumns(), 1);
  pipe.getRange(1, lastCol + 1).setValue('My Private Notes');
  ctx.run(`loadDemoData_(${ss()}); importProspects_(${ss()});`);
  pipe.getRange(3, lastCol + 1).setValue('call on Tuesday');
  ctx.run(`qualifyProspects_(${ss()})`);
  assert.strictEqual(pipe.getRange(3, lastCol + 1).getValue(), 'call on Tuesday');
});

// ---------------------------------------------------------------- qualification
test('qualify: statuses, notes and idempotency', () => {
  const ctx = fresh();
  ctx.run(`loadDemoData_(${ss()}); importProspects_(${ss()});`);
  const s = ctx.run(`qualifyProspects_(${ss()})`);
  assert.match(s.summary, /11 Qualified/);
  assert.match(s.summary, /7 Needs Review/);
  assert.match(s.summary, /5 Disqualified/);
  assert.strictEqual(ctx.run(`qualifyProspects_(${ss()})`).outcome, 'Nothing to do');
  assert.ok(byCompany(ctx, 'Gridnote').qualifiedAt instanceof Date);
});

test('re-qualify selected: fixing an email moves a Needs Review prospect to Qualified', () => {
  const ctx = fresh();
  ctx.run(`loadDemoData_(${ss()}); importProspects_(${ss()}); qualifyProspects_(${ss()});`);
  const t = byCompany(ctx, 'Tidewater Labs');
  assert.strictEqual(t.status, 'Needs Review');
  const pipe = ctx.ss.getSheetByName('Pipeline');
  const emailCol = ctx.run(`Table.open(${ss()}.getSheetByName(SHEETS.PIPELINE), PIPELINE_SCHEMA).columnOf('contactEmail')`);
  pipe.getRange(t._row, emailCol).setValue('isla@tidewater.example');
  ctx.run(`qualifyProspects_(${ss()}, { rows: [${t._row}] })`);
  const after = byCompany(ctx, 'Tidewater Labs');
  assert.strictEqual(after.status, 'Qualified');
  assert.strictEqual(after.dataIssues, '');
});

test('time budget: a run stops cleanly and the next run continues without duplicates', () => {
  const ctx = fresh();
  ctx.run(`loadDemoData_(${ss()}); importProspects_(${ss()});`);
  setConfig(ctx, 'MAX_RUNTIME_SECONDS', '1');
  ctx.run('Run_.prototype.elapsedMs = function () { return 5000; };');
  const s1 = ctx.run(`qualifyProspects_(${ss()})`);
  assert.strictEqual(s1.stoppedEarly, true);
  assert.strictEqual(pipelineRecords(ctx).filter(r => r.status === 'Imported').length, 23, 'nothing processed past the limit');
  setConfig(ctx, 'MAX_RUNTIME_SECONDS', '270');
  ctx.run(`qualifyProspects_(${ss()})`);
  assert.strictEqual(pipelineRecords(ctx).filter(r => r.status === 'Imported').length, 0);
});

test('concurrency: a second action cannot run while the document lock is held', () => {
  const ctx = fresh();
  ctx.run('LockService.getDocumentLock = function () { return { tryLock: function () { return false; }, releaseLock: function () {} }; };');
  assert.throws(() => ctx.run(`importProspects_(${ss()})`), /Another ProspectFlow action is still running/);
});

// ---------------------------------------------------------------- AI enrichment
test('AI: batch prompt marks prospects, records the batch and contains no PII', () => {
  const ctx = fresh();
  ctx.run(`loadDemoData_(${ss()}); importProspects_(${ss()}); qualifyProspects_(${ss()});`);
  const res = ctx.run(`generateAiBatch_(${ss()})`);
  assert.strictEqual(res.count, 10);
  const awaiting = pipelineRecords(ctx).filter(r => r.status === 'Awaiting AI Enrichment');
  assert.strictEqual(awaiting.length, 10);
  awaiting.forEach(r => {
    assert.strictEqual(r.aiBatchId, res.batchId);
    assert.ok(!res.prompt.includes(r.contactEmail), 'email in prompt');
    assert.ok(!res.prompt.includes(r.contactName), 'name in prompt');
  });
  const batch = ctx.run(`latestPendingBatch_(${ss()})`);
  assert.strictEqual(batch.batchId, res.batchId);
  assert.strictEqual(ctx.run(`generateAiBatch_(${ss()})`).count, 1, 'next batch picks up the remaining Qualified prospect');
});

test('AI import: real ChatGPT reply (samples/chatgpt-response-example.json) imports cleanly; only P-0025 flagged', () => {
  const ctx = fresh();
  ctx.run(`loadDemoData_(${ss()}); importProspects_(${ss()}); qualifyProspects_(${ss()}); generateAiBatch_(${ss()});`);
  const reply = require('../samples/chatgpt-response-example.json');
  // Same deterministic prospect IDs as the live run; only the batch ID (timestamp-based) differs.
  reply.batch_id = ctx.run(`latestPendingBatch_(${ss()}).batchId`);
  const res = ctx.run(`importAiResults_(${ss()}, ${JSON.stringify(JSON.stringify(reply))})`);
  assert.strictEqual(res.ok, true);
  assert.strictEqual(res.accepted, 10);
  assert.strictEqual(res.rejected, 0);
  assert.strictEqual(res.flagged, 1);
  const flagged = res.outcomes.filter(o => o.reasons && o.reasons.length);
  assert.strictEqual(flagged.map(o => o.prospectId).join(','), 'P-0025');
  assert.ok(flagged[0].reasons.some(r => r.startsWith('LOW_CONFIDENCE')));
  assert.strictEqual(ctx.run(`latestPendingBatch_(${ss()})`), null, 'batch complete');
  ctx.run(`generateOutreach_(${ss()})`);
  const northbeam = byCompany(ctx, 'Northbeam Payments');
  assert.strictEqual(northbeam.outreachMode, ctx.run('OUTREACH_MODE.TEMPLATE'), 'flagged AI draft falls back to the template');
  assert.strictEqual(byCompany(ctx, 'BrightLoop Analytics').outreachMode, ctx.run('OUTREACH_MODE.AI'));
});

test('AI import: malformed rejected without changes; valid accepted; repeat skipped; batch partial then complete', () => {
  const ctx = fresh();
  ctx.run(`loadDemoData_(${ss()}); importProspects_(${ss()}); qualifyProspects_(${ss()}); generateAiBatch_(${ss()});`);
  const before = JSON.stringify(pipelineRecords(ctx));
  const bad = ctx.run(`importAiResults_(${ss()}, demoMalformedAiResponse_())`);
  assert.strictEqual(bad.ok, false);
  assert.strictEqual(JSON.stringify(pipelineRecords(ctx)), before, 'malformed input changed nothing');

  const sample = ctx.run(`buildDemoAiResponse_(Table.open(${ss()}.getSheetByName(SHEETS.PIPELINE), PIPELINE_SCHEMA).records(), latestPendingBatch_(${ss()}).batchId)`);
  const ok = ctx.run(`importAiResults_(${ss()}, ${JSON.stringify(sample)})`);
  assert.strictEqual(ok.accepted, 9);
  assert.strictEqual(ok.rejected, 2, 'Ledgerly (bad score) + P-0999 (unknown)');
  assert.strictEqual(ok.flagged >= 2, true);
  assert.strictEqual(ctx.run(`latestPendingBatch_(${ss()}).status`), 'Partially Imported');

  const again = ctx.run(`importAiResults_(${ss()}, ${JSON.stringify(sample)})`);
  assert.strictEqual(again.accepted, 0);
  assert.strictEqual(again.skipped, 9);

  const ledgerly = byCompany(ctx, 'Ledgerly');
  const fix = JSON.stringify({ results: [Object.assign(ctx.run('demoAiResultsByCompany_()')['Ledgerly'], { prospect_id: ledgerly.prospectId, qualification_score: 77 })] });
  const fixed = ctx.run(`importAiResults_(${ss()}, ${JSON.stringify(fix)})`);
  assert.strictEqual(fixed.accepted, 1);
  assert.strictEqual(ctx.run(`latestPendingBatch_(${ss()})`), null, 'batch complete');
  const batchRow = ctx.run(`Table.open(${ss()}.getSheetByName(SHEETS.AI), AI_BATCH_SCHEMA).records()[0]`);
  assert.strictEqual(batchRow.status, 'Complete');
  assert.strictEqual(batchRow.accepted, 10);
});

test('AI import: formula-like text from the AI is stored as plain text', () => {
  const ctx = fresh();
  assert.strictEqual(ctx.run(`cellSafe_('=IMPORTXML("http://x.example","//a")')`), `'=IMPORTXML("http://x.example","//a")`);
  assert.strictEqual(ctx.run(`cellSafe_('Hello')`), 'Hello');
  assert.strictEqual(ctx.run(`cellSafe_(42)`), 42);
});

test('release pending AI requests returns prospects to Qualified', () => {
  const ctx = fresh();
  ctx.run(`loadDemoData_(${ss()}); importProspects_(${ss()}); qualifyProspects_(${ss()}); generateAiBatch_(${ss()}); releasePendingAi_(${ss()});`);
  assert.strictEqual(pipelineRecords(ctx).filter(r => r.status === 'Awaiting AI Enrichment').length, 0);
  assert.strictEqual(pipelineRecords(ctx).filter(r => r.status === 'Qualified').length, 11);
  assert.ok(pipelineRecords(ctx).every(r => r.status !== 'Qualified' || !r.aiBatchId));
});

// ---------------------------------------------------------------- outreach & approval
test('outreach: AI and template copy generated once; hand edits kept; approval rules enforced', () => {
  const ctx = fresh();
  const appr = throughApproval(ctx);
  assert.strictEqual(appr.changed, 10);
  const recs = pipelineRecords(ctx);
  assert.strictEqual(recs.filter(r => r.outreachMode === 'ai').length, 7);
  assert.strictEqual(recs.filter(r => r.outreachMode === 'template').length, 3 + 2, '3 new + 2 earlier-campaign rows');
  recs.filter(r => r.status === 'Approved').forEach(r => assert.ok(!/\{\{/.test(r.emailBody), 'placeholders resolved for ' + r.prospectId));
  assert.strictEqual(ctx.run(`generateOutreach_(${ss()})`).outcome, 'Nothing to do', 'idempotent');
  const dq = byCompany(ctx, 'Halcyon Freight');
  const res = ctx.run(`transitionRows_(${ss()}, [${dq._row}], STATUS.APPROVED, 'manual')`);
  assert.strictEqual(res.changed, 0);
  assert.match(res.rejected[0].reason, /Cannot move from "Disqualified"/);
});

// ---------------------------------------------------------------- drafts
test('drafts: dry run calls no Gmail API and logs exactly what would be created', () => {
  const ctx = fresh();
  throughApproval(ctx);
  ctx.run(`refreshFollowUps_(${ss()})`);
  const res = ctx.run(`createDrafts_(${ss()}, { live: false })`);
  assert.strictEqual(res.wouldCreate, 11, '10 initial + 1 follow-up (P-0001)');
  assert.strictEqual(ctx.state.drafts.length, 0, 'Gmail API not called');
  const dryLogs = ctx.run(`Table.open(${ss()}.getSheetByName(SHEETS.LOGS), LOG_SCHEMA).records().filter(l => l.level === 'DRY_RUN').length`);
  assert.strictEqual(dryLogs, 11);
  assert.ok(pipelineRecords(ctx).every(r => r.status !== 'Draft Created'), 'statuses untouched by dry run');
});

test('drafts: live mode requires DRY_RUN=FALSE and confirmation; synthetic blocked by default', () => {
  const ctx = fresh();
  throughApproval(ctx);
  assert.throws(() => ctx.run(`createDrafts_(${ss()}, { live: true, confirmed: true })`), /DRY_RUN is TRUE/);
  setConfig(ctx, 'DRY_RUN', 'FALSE');
  assert.throws(() => ctx.run(`createDrafts_(${ss()}, { live: true })`), /confirmation/);
  assert.throws(() => ctx.run(`createDrafts_(${ss()}, { live: true, confirmed: true })`), /confirmation/, 'plan fingerprint required');
  const res = liveDrafts(ctx);
  assert.strictEqual(res.created, 0);
  assert.ok(res.items.every(i => /Synthetic record/.test(i.reason)));
  assert.strictEqual(ctx.state.drafts.length, 0);
});

test('drafts: live creation records IDs, holds failures for reconciliation, never duplicates', () => {
  const ctx = fresh();
  throughApproval(ctx);
  setConfig(ctx, 'DRY_RUN', 'FALSE');
  setConfig(ctx, 'ALLOW_LIVE_DRAFTS_FOR_SYNTHETIC', 'TRUE');
  ctx.state.gmailFailFor.add('Maya Chen <maya@brightloop.example>');
  const res = liveDrafts(ctx);
  assert.strictEqual(res.created, 9);
  assert.strictEqual(res.failed, 1);
  let maya = byCompany(ctx, 'BrightLoop Analytics');
  assert.strictEqual(maya.status, 'Approved');
  assert.ok(maya.draftId.startsWith('UNCERTAIN:'), 'error from Gmail = unknown outcome, row held');
  assert.match(maya.lastError, /simulated API failure/);
  const drafted = pipelineRecords(ctx).filter(r => r.status === 'Draft Created');
  assert.strictEqual(drafted.length, 9);
  drafted.forEach(r => { assert.ok(r.draftId.startsWith('r-mock-')); assert.strictEqual(r.draftStage, 'initial'); assert.strictEqual(r.lastError, ''); });

  ctx.state.gmailFailFor.clear();
  const held = liveDrafts(ctx);
  assert.strictEqual(held.created, 0, 'held row is NOT retried automatically');
  assert.match(held.items.find(i => i.company === 'BrightLoop Analytics').reason, /Held/);

  // Reconciliation: the user checked Gmail, found no draft, and cleared the Gmail Draft ID cell.
  setCell(ctx, maya, 'draftId', '');
  const retry = liveDrafts(ctx);
  assert.strictEqual(retry.created, 1, 'retried only after the user confirmed the draft does not exist');
  assert.strictEqual(ctx.state.drafts.length, 10, 'no duplicate drafts');
  assert.strictEqual(liveDrafts(ctx).created, 0);

  const mime = ctx.state.drafts[0].mime;
  assert.match(mime, /^To: .+ <.+@.+\.example>\r\n/);
  assert.match(mime, /Content-Type: text\/plain; charset=UTF-8/);
  const body = Buffer.from(mime.split('\r\n\r\n')[1].replace(/\r\n/g, ''), 'base64').toString('utf8');
  assert.match(body, /^Hi \w+,/);
  assert.ok(!/\{\{/.test(body));
});

// ---------------------------------------------------------------- pipeline tracking
test('pipeline: sent, follow-up, reply and conversion tracking with timestamps', () => {
  const ctx = fresh();
  throughApproval(ctx);
  setConfig(ctx, 'DRY_RUN', 'FALSE');
  setConfig(ctx, 'ALLOW_LIVE_DRAFTS_FOR_SYNTHETIC', 'TRUE');
  liveDrafts(ctx);
  const g = byCompany(ctx, 'Gridnote');
  ctx.run(`transitionRows_(${ss()}, [${g._row}], STATUS.SENT, 'manual')`);
  let r = byCompany(ctx, 'Gridnote');
  assert.strictEqual(r.status, 'Sent');
  assert.strictEqual(r.touchCount, 1);
  assert.strictEqual(new Date(r.nextFollowUpAt).getTime(), NOW.getTime() + 4 * 864e5);

  ctx.run(`Clock.freeze(new Date('${new Date(NOW.getTime() + 5 * 864e5).toISOString()}'))`);
  ctx.run(`refreshFollowUps_(${ss()})`);
  assert.strictEqual(byCompany(ctx, 'Gridnote').status, 'Follow-Up Due');
  const res = liveDrafts(ctx);
  const fu = res.items.find(i => i.company === 'Gridnote');
  assert.strictEqual(fu.stage, 'follow_up_1');
  assert.strictEqual(fu.subject, 'Re: ' + r.emailSubject);
  ctx.run(`transitionRows_(${ss()}, [${g._row}], STATUS.SENT, 'manual')`);
  ctx.run(`transitionRows_(${ss()}, [${g._row}], STATUS.REPLIED, 'manual')`);
  ctx.run(`transitionRows_(${ss()}, [${g._row}], STATUS.CONVERTED, 'manual')`);
  r = byCompany(ctx, 'Gridnote');
  assert.strictEqual(r.touchCount, 2);
  assert.ok(r.repliedAt instanceof Date && r.convertedAt instanceof Date);
  assert.strictEqual(r.nextFollowUpAt, '');
  const back = ctx.run(`transitionRows_(${ss()}, [${g._row}], STATUS.QUALIFIED, 'manual')`);
  assert.strictEqual(back.changed, 0, 'converted lead cannot be reprocessed');
});

test('onEdit guard: illegal dropdown change is reverted; legal change applies side effects', () => {
  const ctx = fresh();
  throughApproval(ctx);
  const pipe = ctx.ss.getSheetByName('Pipeline');
  const statusCol = ctx.run(`Table.open(${ss()}.getSheetByName(SHEETS.PIPELINE), PIPELINE_SCHEMA).columnOf('status')`);
  const dq = byCompany(ctx, 'Halcyon Freight');
  pipe.getRange(dq._row, statusCol).setValue('Approved');
  ctx.g.__edit = { range: pipe.getRange(dq._row, statusCol), value: 'Approved', oldValue: 'Disqualified' };
  ctx.run('onEdit(this.__edit)');
  assert.strictEqual(pipe.getRange(dq._row, statusCol).getValue(), 'Disqualified');
  assert.ok(ctx.ss.toasts.some(t => /Cannot move/.test(t.msg)));

  const p1 = byCompany(ctx, 'Lumen Ledger'); // Sent -> Replied is legal
  pipe.getRange(p1._row, statusCol).setValue('Replied');
  ctx.g.__edit = { range: pipe.getRange(p1._row, statusCol), value: 'Replied', oldValue: 'Sent' };
  ctx.run('onEdit(this.__edit)');
  const after = byCompany(ctx, 'Lumen Ledger');
  assert.strictEqual(after.status, 'Replied');
  assert.ok(after.repliedAt instanceof Date);
  assert.strictEqual(after.nextFollowUpAt, '');

  const ap = pipelineRecords(ctx).find(r => r.status === 'Approved');
  pipe.getRange(ap._row, statusCol).setValue('Draft Created');
  ctx.g.__edit = { range: pipe.getRange(ap._row, statusCol), value: 'Draft Created', oldValue: 'Approved' };
  ctx.run('onEdit(this.__edit)');
  assert.strictEqual(pipe.getRange(ap._row, statusCol).getValue(), 'Approved', 'automation-only status rejected');
});

// ---------------------------------------------------------------- dashboard, logs, demo
test('dashboard: KPIs, synthetic banner, scope filter, charts not duplicated', () => {
  const ctx = fresh();
  throughApproval(ctx);
  const m = ctx.run(`refreshDashboard_(${ss()})`);
  assert.strictEqual(m.total, 25);
  assert.strictEqual(m.synthetic, 25);
  assert.strictEqual(m.qualified, 13, '11 new + 2 earlier-campaign prospects');
  assert.strictEqual(m.enriched, 9);
  assert.strictEqual(m.sent, 2);
  assert.strictEqual(m.converted, 1);
  const dash = ctx.ss.getSheetByName('Dashboard');
  assert.match(dash.getRange('B3').getValue(), /SYNTHETIC DEMONSTRATION DATA/);
  assert.strictEqual(dash.getCharts().length, 2);
  dash.getRange('C2').setValue('Real only');
  const real = ctx.run(`refreshDashboard_(${ss()})`);
  assert.strictEqual(real.total, 0);
  assert.strictEqual(dash.getCharts().length, 2, 'charts rebuilt, not duplicated');
  assert.strictEqual(dash.getRange('C2').getValue(), 'Real only', 'scope preserved');
});

test('logs and run history record every action with measured durations', () => {
  const ctx = fresh();
  throughApproval(ctx);
  const runs = ctx.run(`Table.open(${ss()}.getSheetByName(SHEETS.RUNS), RUN_SCHEMA).records()`);
  const actions = runs.map(r => r.action);
  ['initialize', 'load-demo', 'import', 'qualify', 'ai-prompt', 'ai-import', 'outreach', 'status:Approved'].forEach(a => assert.ok(actions.includes(a), a));
  runs.forEach(r => assert.ok(typeof r.durationMs === 'number' && r.durationMs >= 0));
  const logs = ctx.run(`Table.open(${ss()}.getSheetByName(SHEETS.LOGS), LOG_SCHEMA).records()`);
  assert.ok(logs.length > 50);
  assert.ok(logs.every(l => l.runId && l.level && l.message));
});

test('demo: full dry-run demo works twice in a row and reset removes only synthetic rows', () => {
  const ctx = fresh({ init: false });
  const report = ctx.run(`runFullDemo_(${ss()})`);
  assert.match(report.intro, /11 draft\(s\) would be created/);
  assert.strictEqual(ctx.state.drafts.length, 0);
  const report2 = ctx.run(`runFullDemo_(${ss()})`);
  assert.match(report2.intro, /11 draft\(s\) would be created/);
  assert.strictEqual(pipelineRecords(ctx).length, 25, 'second demo run replaced, not duplicated, the data');
  ctx.run(`resetDemoData_(${ss()})`);
  assert.strictEqual(pipelineRecords(ctx).length, 0);
  assert.strictEqual(ctx.ss.getSheetByName('Raw Imports').getLastRow(), 1);
});

test('demo refuses to run in a spreadsheet that contains real prospects', () => {
  const ctx = fresh();
  ctx.run(`(function(){ const t = Table.open(${ss()}.getSheetByName(SHEETS.PIPELINE), PIPELINE_SCHEMA); t.append([{ prospectId: 'P-0001', status: 'Imported', companyName: 'Real Co', dataOrigin: 'Real' }]); t.commit(); })()`);
  assert.throws(() => ctx.run(`runFullDemo_(${ss()})`), /real prospects/);
  assert.throws(() => ctx.run(`loadDemoData_(${ss()})`), /non-synthetic/);
});

test('menu handlers are public, exist, and the menu builds', () => {
  const ctx = fresh();
  ctx.run('onOpen()');
  const menu = ctx.state.menus[0];
  const names = [];
  const walk = (m) => m.items.forEach(([label, fn]) => { if (label === 'sub') walk(fn); else if (fn) names.push(fn); });
  walk(menu);
  assert.ok(names.length >= 20);
  names.forEach(n => {
    assert.ok(!n.endsWith('_'), n + ' must be public');
    assert.strictEqual(ctx.run(`typeof ${n}`), 'function', n + ' is not defined');
  });
});

test('UI: dialogs render with escaped payloads and handlers report errors as alerts', () => {
  const ctx = fresh();
  ctx.run(`showReport_('t', { intro: '</script><script>alert(1)</script>', sections: [] })`);
  const html = ctx.state.dialogs[0].html;
  assert.ok(!html.includes('</script><script>alert(1)'), 'payload must not break out of the script tag');
  assert.ok(html.includes('\\u003c/script>'));
  ctx.run(`SpreadsheetApp.getActiveSpreadsheet().setActiveSheet(SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Config'))`);
  ctx.run('menuApproveSelected()');
  assert.match(ctx.state.alerts.pop()[1], /Select one or more rows/);
  const r = ctx.run(`importAiResultsFromDialog('not json')`);
  assert.strictEqual(r.ok, false);
});

test('security: source has no code path that sends email or calls external services', () => {
  const fs = require('fs');
  const path = require('path');
  const dir = path.join(__dirname, '..', 'src');
  const src = fs.readdirSync(dir).filter(f => /\.(gs|html)$/.test(f)).map(f => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
  [/\.send\s*\(/, /Drafts\.send/, /Messages\.send/, /\bGmailApp\b/, /\bMailApp\b/, /\bUrlFetchApp\.fetch\s*\(/, /\bDriveApp\b/]
    .forEach(re => assert.ok(!re.test(src.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')), 'forbidden pattern ' + re));
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'appsscript.json'), 'utf8'));
  assert.deepStrictEqual(manifest.oauthScopes.sort(), [
    'https://www.googleapis.com/auth/gmail.compose',
    'https://www.googleapis.com/auth/script.container.ui',
    'https://www.googleapis.com/auth/spreadsheets.currentonly',
  ]);
});

test('UI smoke: every menu item runs on a demo workspace without an unexpected error', () => {
  const ctx = fresh();
  ctx.run('menuRunDemo()');
  assert.strictEqual(ctx.state.dialogs.pop().title, 'Demo complete (dry run)');
  const pipe = ctx.ss.getSheetByName('Pipeline');
  ctx.ss.setActiveSheet(pipe);
  ctx.ss.activeRange = pipe.getRange(2, 1, 6, 3);
  ctx.state.nextPromptText = '';
  const handlers = ['menuImport', 'menuQualify', 'menuGenerateAiPrompt', 'menuShowLatestPrompt', 'menuImportAiResults',
    'menuGenerateOutreach', 'menuPreviewOutreach', 'menuApproveSelected', 'menuPreviewDrafts', 'menuCreateDrafts',
    'menuMarkSent', 'menuMarkReplied', 'menuMarkConverted', 'menuMarkClosed', 'menuRefreshFollowUps',
    'menuRequalifySelected', 'menuRegenerateOutreachSelected', 'menuReleasePendingAi', 'menuRefreshDashboard',
    'menuRunTests', 'menuAbout', 'menuInitialize', 'menuResetDemo', 'menuLoadDemo'];
  handlers.forEach(h => {
    ctx.state.alerts.length = 0;
    ctx.run(h + '()');
    ctx.state.alerts.forEach(a => assert.ok(!/Unexpected error/.test(String(a[1])), h + ': ' + a[1]));
  });
  const tests = ctx.ss.getSheetByName('Test Results');
  assert.ok(tests && /\d+ passed, 0 failed/.test(tests.getRange(tests.getLastRow(), 1).getValue()), 'in-sheet tests pass');
  assert.ok(ctx.state.dialogs.some(d => d.title.startsWith('AI batch B-')), 'prompt dialog opened');
  assert.ok(ctx.state.dialogs.some(d => d.title === 'Import AI results'), 'import dialog opened');
  assert.strictEqual(ctx.state.drafts.length, 0, 'DRY_RUN default: no drafts');
});

// ---------------------------------------------------------------- audit regressions
test('regression #1: initialization keeps templates active (Google sets insertCheckboxes cells to false)', () => {
  const ctx = fresh();
  const active = () => JSON.parse(ctx.run(`JSON.stringify(TemplateRepo.load(${ss()}).filter(t => t.active).map(t => t.templateId))`));
  assert.deepStrictEqual(active(), ['T-INITIAL', 'T-INITIAL-CRO', 'T-FOLLOW-1', 'T-FOLLOW-2']);
  const tpl = ctx.ss.getSheetByName('Templates');
  tpl.getRange(3, 4).setValue(false); // user deactivates T-INITIAL-CRO
  ctx.run(`initializeWorkspace_(${ss()})`);
  assert.deepStrictEqual(active(), ['T-INITIAL', 'T-FOLLOW-1', 'T-FOLLOW-2'], 're-initialization preserves user choices');
  assert.ok(tpl.validations.some(v => v.rule.kind === 'validation' && v.rule.calls.some(c => c[0] === 'requireCheckbox')), 'checkbox UI via validation');
});

test('regression #2: Gmail creates the draft but the response is lost -> held, never duplicated', () => {
  const ctx = fresh();
  throughApproval(ctx);
  setConfig(ctx, 'DRY_RUN', 'FALSE');
  setConfig(ctx, 'ALLOW_LIVE_DRAFTS_FOR_SYNTHETIC', 'TRUE');
  const to = 'Maya Chen <maya@brightloop.example>';
  ctx.state.gmailFailAfterCreateFor.add(to);
  liveDrafts(ctx);
  ctx.state.gmailFailAfterCreateFor.clear();
  assert.strictEqual(ctx.state.drafts.filter(d => d.to === to).length, 1, 'draft exists in Gmail');
  const maya = byCompany(ctx, 'BrightLoop Analytics');
  assert.ok(maya.draftId.startsWith('UNCERTAIN:'));
  assert.match(maya.lastError, /outcome unknown/);
  liveDrafts(ctx);
  liveDrafts(ctx);
  assert.strictEqual(ctx.state.drafts.filter(d => d.to === to).length, 1, 'retries never create a second draft');
  // Reconciliation via the Status dropdown: the user found the draft in Gmail.
  const pipe = ctx.ss.getSheetByName('Pipeline');
  const statusCol = setCell(ctx, maya, 'status', 'Draft Created');
  ctx.g.__edit = { range: pipe.getRange(maya._row, statusCol), value: 'Draft Created', oldValue: 'Approved' };
  ctx.run('onEdit(this.__edit)');
  const after = byCompany(ctx, 'BrightLoop Analytics');
  assert.strictEqual(after.status, 'Draft Created');
  assert.strictEqual(after.lastError, '');
});

test('regression #2: the uncertain marker is persisted and flushed BEFORE the Gmail call; flush precedes lock release', () => {
  const ctx = fresh();
  throughApproval(ctx);
  setConfig(ctx, 'DRY_RUN', 'FALSE');
  setConfig(ctx, 'ALLOW_LIVE_DRAFTS_FOR_SYNTHETIC', 'TRUE');
  const seen = [];
  ctx.state.onGmailCreate = (to) => {
    const r = pipelineRecords(ctx).find(x => x.contactEmail && to.includes('<' + x.contactEmail + '>'));
    seen.push({ marker: r.draftId, flushedJustBefore: ctx.state.events[ctx.state.events.length - 1] === 'flush' });
  };
  ctx.state.events.length = 0;
  liveDrafts(ctx);
  assert.strictEqual(seen.length, 10);
  seen.forEach(x => { assert.ok(x.marker.startsWith('UNCERTAIN:'), 'marker on sheet during call'); assert.ok(x.flushedJustBefore, 'flushed'); });
  const ev = ctx.state.events;
  ev.forEach((e, i) => { if (e === 'release') assert.strictEqual(ev[i - 1], 'flush', 'flush before every lock release'); });
});

test('regression #3: statuses pasted in bulk do not authorize drafts', () => {
  const ctx = fresh();
  throughApproval(ctx);
  const pipe = ctx.ss.getSheetByName('Pipeline');
  const dq = pipelineRecords(ctx).filter(r => r.status === 'Disqualified').slice(0, 2);
  // Give them copy, then paste "Approved" over both Status cells at once.
  dq.forEach(r => { setCell(ctx, r, 'emailSubject', 'Hello'); setCell(ctx, r, 'emailBody', 'Hi there, a clean email.'); });
  const statusCol = setCell(ctx, dq[0], 'status', 'Approved');
  setCell(ctx, dq[1], 'status', 'Approved');
  if (dq[1]._row === dq[0]._row + 1) {
    ctx.g.__edit = { range: pipe.getRange(dq[0]._row, statusCol, 2, 1), value: undefined, oldValue: undefined };
    ctx.run('onEdit(this.__edit)');
    assert.ok(ctx.ss.toasts.some(t => /do not count as approval/.test(t.msg)));
  }
  const plan = ctx.run(`createDrafts_(${ss()}, { live: false })`);
  dq.forEach(r => {
    const item = plan.items.find(i => i.prospectId === r.prospectId);
    assert.strictEqual(item.action, 'skip');
    assert.match(item.reason, /No approval record/);
  });
  const res = ctx.run(`transitionRows_(${ss()}, [${dq.map(r => r._row).join(',')}], STATUS.APPROVED, 'manual')`);
  assert.strictEqual(res.changed, 0, 'cannot be re-approved in place either');
});

test('regression #6: approved email edited to "Hi [Your Name]," is blocked at draft time and at re-approval', () => {
  const ctx = fresh();
  throughApproval(ctx);
  const r = byCompany(ctx, 'Fernway Commerce');
  setCell(ctx, r, 'emailBody', 'Hi [Your Name],\n\nShort note.');
  const item = ctx.run(`createDrafts_(${ss()}, { live: false })`).items.find(i => i.prospectId === r.prospectId);
  assert.strictEqual(item.action, 'skip');
  assert.match(item.reason, /changed after approval/);
  const res = ctx.run(`transitionRows_(${ss()}, [${r._row}], STATUS.APPROVED, 'manual')`);
  assert.match(res.rejected[0].reason, /BRACKET_PLACEHOLDER/);
});

test('regression #4: blank or misspelled DRY_RUN stops every action instead of enabling live mode', () => {
  const ctx = fresh();
  throughApproval(ctx);
  ['', 'TRU'].forEach(v => {
    setConfig(ctx, 'DRY_RUN', v);
    assert.throws(() => ctx.run(`createDrafts_(${ss()}, { live: false })`), /DRY_RUN must be TRUE or FALSE/);
    ctx.state.alerts.length = 0;
    ctx.run('menuCreateDrafts()');
    assert.match(String(ctx.state.alerts[0][1]), /DRY_RUN must be TRUE or FALSE/);
  });
  assert.strictEqual(ctx.state.drafts.length, 0);
});

test('regression #5: plan changed after confirmation -> nothing is created', () => {
  const ctx = fresh();
  throughApproval(ctx);
  setConfig(ctx, 'DRY_RUN', 'FALSE');
  setConfig(ctx, 'ALLOW_LIVE_DRAFTS_FOR_SYNTHETIC', 'TRUE');
  const fp = ctx.run(`previewLiveDraftPlan_(${ss()}).fingerprint`);
  // While the confirmation dialog is open, a prospect is moved back (plan count changes).
  const r = byCompany(ctx, 'Quillstack');
  ctx.run(`transitionRows_(${ss()}, [${r._row}], STATUS.QUALIFIED, 'manual')`);
  assert.throws(() => ctx.run(`createDrafts_(${ss()}, { live: true, confirmed: true, planFingerprint: '${fp}' })`), /plan changed/);
  assert.strictEqual(ctx.state.drafts.length, 0);
  assert.ok(pipelineRecords(ctx).every(x => !String(x.draftId).startsWith('UNCERTAIN')), 'no markers written');
});

test('regression #7: user formulas and concurrent edits to other cells survive application writes', () => {
  const ctx = fresh();
  const pipe = ctx.ss.getSheetByName('Pipeline');
  const lastCol = pipe.getLastColumn();
  pipe.insertColumnsAfter(pipe.getMaxColumns(), 1);
  pipe.getRange(1, lastCol + 1).setValue('Days Since Import');
  ctx.run(`loadDemoData_(${ss()}); importProspects_(${ss()});`);
  pipe.getRange(3, lastCol + 1).setFormula('=TODAY()-S3');
  const notesCol = ctx.run(`Table.open(${ss()}.getSheetByName(SHEETS.PIPELINE), PIPELINE_SCHEMA).columnOf('notes')`);
  pipe.getRange(3, notesCol).setFormula('=IF(D3>50,"hot","")');
  ctx.run(`qualifyProspects_(${ss()})`);
  assert.strictEqual(pipe.getRange(3, lastCol + 1).getFormulas()[0][0], '=TODAY()-S3', 'user-column formula preserved');
  assert.strictEqual(pipe.getRange(3, notesCol).getFormulas()[0][0], '=IF(D3>50,"hot","")', 'formula in untouched app column preserved');
  // Concurrent edit: a user changes Notes between the run's read and its write.
  ctx.run(`(function(){ const t = Table.open(${ss()}.getSheetByName(SHEETS.PIPELINE), PIPELINE_SCHEMA); const r = t.records()[3];
    ${ss()}.getSheetByName(SHEETS.PIPELINE).getRange(r._row, t.columnOf('notes')).setValue('typed during run');
    t.update(r, { qualificationNotes: 'changed by run' }); t.commit(); })()`);
  const rec = pipelineRecords(ctx)[3];
  assert.strictEqual(rec.notes, 'typed during run');
  assert.strictEqual(rec.qualificationNotes, 'changed by run');
});

test('regression #8: contact details in descriptions are redacted from the generated prompt', () => {
  const ctx = fresh();
  ctx.run(`loadDemoData_(${ss()}); importProspects_(${ss()}); qualifyProspects_(${ss()});`);
  const r = byCompany(ctx, 'Gridnote');
  setCell(ctx, r, 'description', 'Gridnote is a planner. Contact Hannah Weiss at hannah@gridnote.example or +1 512 555 0142.');
  const res = ctx.run(`generateAiBatch_(${ss()})`);
  ['Hannah Weiss', 'hannah@gridnote.example', '555 0142'].forEach(x => assert.ok(!res.prompt.includes(x), 'leaked ' + x));
  assert.strictEqual(res.redactions, 3);
});

test('verification blocker: closed P-0001 + bulk-pasted Follow-Up Due -> no follow-up planned', () => {
  const ctx = fresh();
  throughApproval(ctx);
  const p1 = byCompany(ctx, 'Lumen Ledger');
  ctx.run(`transitionRows_(${ss()}, [${p1._row}], STATUS.CLOSED, 'manual')`);
  const statusCol = setCell(ctx, p1, 'status', 'Follow-Up Due');
  const pipe = ctx.ss.getSheetByName('Pipeline');
  ctx.g.__edit = { range: pipe.getRange(p1._row, statusCol, 1, 2), value: undefined, oldValue: undefined };
  ctx.run('onEdit(this.__edit)');
  const item = ctx.run(`createDrafts_(${ss()}, { live: false })`).items.find(i => i.prospectId === 'P-0001');
  assert.strictEqual(item.action, 'skip');
  assert.match(item.reason, /closure is recorded/);
  const res = ctx.run(`transitionRows_(${ss()}, [${p1._row}], STATUS.APPROVED, 'manual')`);
  assert.strictEqual(res.changed, 0, 'cannot be revived by re-approval');
});

test('verification regression: changed follow-up recipient -> re-approve via menu action -> follow-up planned', () => {
  const ctx = fresh();
  throughApproval(ctx);
  ctx.run(`refreshFollowUps_(${ss()})`);
  const p1 = byCompany(ctx, 'Lumen Ledger');
  assert.strictEqual(p1.status, 'Follow-Up Due');
  setCell(ctx, p1, 'contactEmail', 'priya.n@lumenledger.example');
  let item = ctx.run(`createDrafts_(${ss()}, { live: false })`).items.find(i => i.prospectId === 'P-0001');
  assert.match(item.reason, /changed after approval/);
  const res = ctx.run(`transitionRows_(${ss()}, [${p1._row}], STATUS.APPROVED, 'manual')`);
  assert.strictEqual(res.changed, 1, JSON.stringify(res.rejected));
  const after = byCompany(ctx, 'Lumen Ledger');
  assert.strictEqual(after.status, 'Follow-Up Due');
  assert.strictEqual(after.touchCount, 1);
  item = ctx.run(`createDrafts_(${ss()}, { live: false })`).items.find(i => i.prospectId === 'P-0001');
  assert.strictEqual(item.action, 'would create');
  assert.strictEqual(item.to, 'priya.n@lumenledger.example');
});

test('dashboard: demo rejections are warnings, not processing errors; charts exclude header rows', () => {
  const ctx = fresh({ init: false });
  ctx.run(`runFullDemo_(${ss()})`);
  const m = ctx.run(`refreshDashboard_(${ss()})`);
  assert.strictEqual(m.logErrors, 0, 'intentional bad AI inputs must not count as processing errors');
  const warns = ctx.run(`Table.open(${ss()}.getSheetByName(SHEETS.LOGS), LOG_SCHEMA).records().filter(l => l.level === 'WARN' && /rejected/.test(l.message)).length`);
  assert.ok(warns >= 3, 'rejections still logged as warnings');
  const charts = ctx.ss.getSheetByName('Dashboard').getCharts();
  assert.deepStrictEqual(charts.map(c => c.spec.ranges[0]), ['B20:C33', 'E20:F28']);
});

module.exports = { tests };
