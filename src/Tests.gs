/**
 * Tests.gs
 * Self-contained test suite for the core logic. Runs in two places:
 *   - inside Google Sheets: ProspectFlow > Setup & Demo > Run Validation Tests
 *   - in Node:              npm test   (together with sheet-level integration tests)
 *
 * Tests use in-memory fixtures only. They never read or write the user's sheets
 * (except writeTestResults_, which writes the results tab when run from the menu).
 */

const Assert = {
  ok: function (cond, msg) { if (!cond) throw new Error(msg || 'Expected condition to be true'); },
  eq: function (actual, expected, msg) {
    if (actual !== expected) throw new Error((msg ? msg + ': ' : '') + 'expected ' + JSON.stringify(expected) + ', got ' + JSON.stringify(actual));
  },
  deepEq: function (actual, expected, msg) {
    const a = JSON.stringify(actual), e = JSON.stringify(expected);
    if (a !== e) throw new Error((msg ? msg + ': ' : '') + 'expected ' + e + ', got ' + a);
  },
  includes: function (haystack, needle, msg) {
    if (String(haystack).indexOf(needle) === -1) throw new Error((msg ? msg + ': ' : '') + 'expected to find "' + needle + '" in "' + Util.truncate(haystack, 200) + '"');
  },
  excludes: function (haystack, needle, msg) {
    if (String(haystack).indexOf(needle) !== -1) throw new Error((msg ? msg + ': ' : '') + 'did not expect "' + needle + '"');
  },
  throws: function (fn, msg) {
    let threw = false;
    try { fn(); } catch (e) { threw = true; }
    if (!threw) throw new Error(msg || 'Expected function to throw');
  },
};

// ---------------- Fixtures ----------------

const TEST_NOW = new Date('2026-03-02T15:00:00Z');

function testConfig_(overrides) {
  const cfg = ConfigService.defaults();
  Object.keys(overrides || {}).forEach(function (k) { cfg[k] = overrides[k]; });
  return cfg;
}

function demoItems_() {
  const map = HeaderMapper.map(DEMO_RAW_HEADERS.slice());
  return demoRawRows_().map(function (row, i) {
    const f = HeaderMapper.extract(row, map.byField);
    return { ref: 'Raw Imports!R' + (i + 2), fields: f, isRepeatedHeader: f.companyName === 'Company' };
  });
}

/** Ingests + qualifies the demo dataset in memory. Returns {records, decisions}. */
function demoPipeline_(cfg) {
  const existing = demoExistingPipeline_(TEST_NOW);
  const res = Ingestion.process(demoItems_(), existing, cfg, TEST_NOW);
  res.newRecords.forEach(function (r) {
    const s = Qualification.score(r, cfg);
    applyQualification_(r, Qualification.decide(s, r, cfg), s, TEST_NOW);
  });
  return { records: existing.concat(res.newRecords), decisions: res.decisions };
}

/** Marks a fixture record as genuinely approved (approval record matches its content). */
function approvedFixture_(r) {
  r.approvalFingerprint = Approval.fingerprint(r);
  return r;
}

function byCompany_(records, name) {
  return records.filter(function (r) { return r.companyName === name; })[0];
}

/** Puts the demo through AI batch selection + sample response, in memory. */
function demoEnriched_(cfg) {
  const p = demoPipeline_(cfg);
  const batchId = 'B-TEST';
  const selected = AiEnrichment.selectForBatch(p.records, cfg.AI_BATCH_SIZE);
  selected.forEach(function (r) { r.aiBatchId = batchId; StatusMachine.apply(r, STATUS.AWAITING_AI, 'system', { now: TEST_NOW }); });
  const parsed = AiEnrichment.parseResponse(buildDemoAiResponse_(p.records, batchId));
  const batches = {}; batches[batchId] = { batchId: batchId };
  const rec = AiEnrichment.reconcile(parsed, p.records, batches, cfg);
  rec.outcomes.forEach(function (o) { if (o.action === 'accept') AiEnrichment.applyResult(o.record, o.value, o.flags, TEST_NOW); });
  return { records: p.records, outcomes: rec.outcomes, batchId: batchId, selected: selected, parsed: parsed };
}

// ---------------- Test registry ----------------

function testCases_() {
  const T = [];
  const add = function (suite, name, fn) { T.push({ suite: suite, name: name, fn: fn }); };
  const A = Assert;

  // ---- Utils ----
  add('Utils', 'normalizeDomain handles protocol, www, path, port and case', function () {
    A.eq(Util.normalizeDomain('https://www.BrightLoop.example/about?x=1'), 'brightloop.example');
    A.eq(Util.normalizeDomain('brightloop.example'), 'brightloop.example');
    A.eq(Util.normalizeDomain('http://app.brightloop.example:8080/'), 'app.brightloop.example');
    A.eq(Util.normalizeDomain('not a url'), '');
  });
  add('Utils', 'normalizeCompanyName strips legal suffixes and punctuation', function () {
    A.eq(Util.normalizeCompanyName('Fernway Commerce Inc.'), Util.normalizeCompanyName('Fernway Commerce'));
    A.eq(Util.normalizeCompanyName('Sprout & Sill, LLC'), 'sprout and sill');
  });
  add('Utils', 'isValidEmail accepts business addresses and rejects malformed ones', function () {
    A.ok(Util.isValidEmail('maya@brightloop.example'));
    A.ok(Util.isValidEmail('ethan.brooks+sales@parcel-wise.example'));
    ['isla-at-tidewater.example', 'a@b', 'a@@b.com', 'a..b@c.com', '', 'x@domain.c'].forEach(function (e) {
      A.ok(!Util.isValidEmail(e), 'should reject ' + e);
    });
  });
  add('Utils', 'parseEmployeeCount parses numbers, ranges and open ranges', function () {
    A.deepEq(Util.parseEmployeeCount(42), { min: 42, max: 42, display: '42' });
    A.eq(Util.parseEmployeeCount('1,200').min, 1200);
    A.deepEq(Util.parseEmployeeCount('51-200'), { min: 51, max: 200, display: '51-200' });
    A.eq(Util.parseEmployeeCount('201+').max, Infinity);
    A.eq(Util.parseEmployeeCount('lots'), null);
    A.eq(Util.parseEmployeeCount('200-50'), null);
  });
  add('Utils', 'Issues format/parse round-trip and blocking detection', function () {
    const text = Issues.format([Issues.make('MISSING_EMAIL', 'No contact email'), Issues.make('MISSING_TITLE', 'No title')]);
    A.deepEq(Issues.codes(text), ['MISSING_EMAIL', 'MISSING_TITLE']);
    A.ok(Issues.hasAny(text, BLOCKING_DATA_ISSUES));
    A.ok(!Issues.hasAny('MISSING_TITLE: No title', BLOCKING_DATA_ISSUES));
  });

  // ---- Config ----
  add('Config', 'default configuration is valid', function () {
    A.deepEq(ConfigService.validate(ConfigService.defaults()), []);
  });
  add('Config', 'invalid settings are reported', function () {
    const errors = ConfigService.validate(testConfig_({ REVIEW_THRESHOLD: 90, OUTREACH_MODE: 'magic', FOLLOW_UP_INTERVAL_DAYS: ['3', 'x'] }));
    A.ok(errors.some(function (e) { return e.indexOf('REVIEW_THRESHOLD') !== -1; }), 'threshold');
    A.ok(errors.some(function (e) { return e.indexOf('OUTREACH_MODE') !== -1; }), 'mode');
    A.ok(errors.some(function (e) { return e.indexOf('FOLLOW_UP_INTERVAL_DAYS') !== -1; }), 'intervals');
  });
  add('Config', 'typed parsing of bool, list and map values', function () {
    A.eq(ConfigService.parseValue('bool', 'TRUE'), true);
    A.eq(ConfigService.parseValue('bool', false), false);
    A.deepEq(ConfigService.parseValue('list', 'a, b,\n c'), ['a', 'b', 'c']);
    A.deepEq(ConfigService.parseValue('map', 'SaaS => Strategy; Fintech=>Web'), [{ key: 'SaaS', value: 'Strategy' }, { key: 'Fintech', value: 'Web' }]);
  });

  // ---- Ingestion ----
  add('Ingestion', 'header mapping understands Apollo-style and simple headers', function () {
    const m = HeaderMapper.map(['First Name', 'Last Name', 'Title', 'Company', 'Company Name for Emails', 'Email', '# Employees', 'Website', 'Company City', 'Keywords']);
    A.eq(m.byField.companyName, 3, 'Company preferred over Company Name for Emails');
    A.eq(m.byField.employeeCount, 6);
    A.eq(m.byField.city, 8);
    A.deepEq(m.unmapped, ['Company Name for Emails', 'Keywords']);
    const s = HeaderMapper.map(['Company name', 'Contact name', 'Business email', 'HQ Location']);
    A.eq(s.byField.contactEmail, 2);
    A.eq(s.byField.location, 3);
  });
  add('Ingestion', 'demo dataset: 23 imported, 3 duplicates, 1 rejected, 1 header row skipped', function () {
    const d = demoPipeline_(testConfig_()).decisions;
    const count = function (a) { return d.filter(function (x) { return x.action === a; }).length; };
    A.eq(count('import'), 23, 'imported');
    A.eq(count('duplicate'), 3, 'duplicates');
    A.eq(count('reject'), 1, 'rejected');
    A.eq(count('skip'), 1, 'skipped');
  });
  add('Ingestion', 'IDs continue after existing prospects and are sequential', function () {
    const d = demoPipeline_(testConfig_()).decisions.filter(function (x) { return x.action === 'import'; });
    A.eq(d[0].prospectId, 'P-0003');
    A.eq(d[d.length - 1].prospectId, 'P-0025');
  });
  add('Ingestion', 'duplicate detection: exact row, email case, www/path domain variant', function () {
    const d = demoPipeline_(testConfig_()).decisions;
    const dups = d.filter(function (x) { return x.action === 'duplicate'; });
    A.eq(dups[0].prospectId, 'P-0003', 'exact repeat of BrightLoop');
    A.eq(dups[1].item.fields.companyName, 'Fernway Commerce Inc.');
    A.eq(dups[1].prospectId, 'P-0004', 'Fernway Inc. with upper-case email');
  });
  add('Ingestion', 'previously processed prospect is detected with its status', function () {
    const d = demoPipeline_(testConfig_()).decisions.filter(function (x) { return x.item.fields.companyName === 'Lumen Ledger'; })[0];
    A.eq(d.action, 'duplicate');
    A.eq(d.prospectId, 'P-0001');
    A.includes(d.issues, 'status: Sent');
  });
  add('Ingestion', 'second contact at an existing company is flagged DUPLICATE_COMPANY', function () {
    const recs = demoPipeline_(testConfig_()).records.filter(function (r) { return r.companyName === 'Quillstack'; });
    A.eq(recs.length, 2);
    A.ok(Issues.hasAny(recs[1].dataIssues, ['DUPLICATE_COMPANY']));
    A.eq(recs[1].status, STATUS.NEEDS_REVIEW);
  });
  add('Ingestion', 'invalid and incomplete records are identified', function () {
    const p = demoPipeline_(testConfig_());
    const rejected = p.decisions.filter(function (x) { return x.action === 'reject'; })[0];
    A.includes(rejected.issues, 'MISSING_COMPANY');
    A.ok(Issues.hasAny(byCompany_(p.records, 'Tidewater Labs').dataIssues, ['INVALID_EMAIL']));
    A.ok(Issues.hasAny(byCompany_(p.records, 'Copperleaf AI').dataIssues, ['INVALID_EMPLOYEE_COUNT']));
    A.ok(Issues.hasAny(byCompany_(p.records, 'Orbital Thread').dataIssues, ['MISSING_EMAIL']));
    A.ok(Issues.hasAny(byCompany_(p.records, 'Northbeam Payments').dataIssues, ['MISSING_DESCRIPTION']));
  });
  add('Ingestion', 're-processing the same rows imports nothing (idempotent)', function () {
    const cfg = testConfig_();
    const first = demoPipeline_(cfg);
    const again = Ingestion.process(demoItems_(), first.records, cfg, TEST_NOW);
    A.eq(again.newRecords.length, 0);
    A.eq(again.decisions.filter(function (d) { return d.action === 'import'; }).length, 0);
  });
  add('Ingestion', 'personal and excluded email domains are flagged', function () {
    const cfg = testConfig_({ EXCLUDED_EMAIL_DOMAINS: ['competitor.example'] });
    const c1 = Ingestion.normalize({ companyName: 'Acme', contactEmail: 'someone@gmail.com' }, cfg, TEST_NOW);
    A.ok(c1.issues.some(function (i) { return i.code === 'PERSONAL_EMAIL'; }));
    const c2 = Ingestion.normalize({ companyName: 'Acme', contactEmail: 'x@sales.competitor.example' }, cfg, TEST_NOW);
    A.ok(c2.issues.some(function (i) { return i.code === 'EXCLUDED_EMAIL_DOMAIN'; }));
  });
  add('Ingestion', 'location is assembled from city/state/country when no HQ column', function () {
    const c = Ingestion.normalize({ companyName: 'Acme', city: 'Austin', state: 'TX', country: 'United States' }, testConfig_(), TEST_NOW);
    A.eq(c.location, 'Austin, TX, United States');
  });

  // ---- Qualification ----
  add('Qualification', 'demo dataset: 11 Qualified, 7 Needs Review, 5 Disqualified', function () {
    const recs = demoPipeline_(testConfig_()).records.filter(function (r) { return r.prospectId >= 'P-0003'; });
    const n = function (s) { return recs.filter(function (r) { return r.status === s; }).length; };
    A.eq(n(STATUS.QUALIFIED), 11, 'qualified');
    A.eq(n(STATUS.NEEDS_REVIEW), 7, 'needs review');
    A.eq(n(STATUS.DISQUALIFIED), 5, 'disqualified');
  });
  add('Qualification', 'hard exclusions disqualify regardless of score', function () {
    const recs = demoPipeline_(testConfig_()).records;
    A.includes(byCompany_(recs, 'Nimbus Kitchen').qualificationNotes, 'keyword "acquired"');
    A.eq(byCompany_(recs, 'Nimbus Kitchen').ruleScore, 100, 'score is still reported');
    A.includes(byCompany_(recs, 'Meridian Health Systems').qualificationNotes, 'more than 1000 employees');
    A.includes(byCompany_(recs, 'Granite Peak Defense').qualificationNotes, 'excluded industry');
  });
  add('Qualification', 'strong fit with missing email goes to Needs Review, not Qualified', function () {
    const r = byCompany_(demoPipeline_(testConfig_()).records, 'Orbital Thread');
    A.eq(r.ruleScore, 100);
    A.eq(r.status, STATUS.NEEDS_REVIEW);
  });
  add('Qualification', 'unknown data is not treated as a miss', function () {
    const cfg = testConfig_();
    const r = { companyName: 'Mystery Co', contactTitle: 'Founder', location: 'Austin, TX', dataIssues: '' };
    const s = Qualification.score(r, cfg);
    A.eq(s.score, 40);
    A.eq(s.potential, 100);
    A.eq(Qualification.decide(s, r, cfg).status, STATUS.NEEDS_REVIEW);
  });
  add('Qualification', 'threshold boundaries are inclusive', function () {
    const cfg = testConfig_({ QUALIFY_THRESHOLD: 85 });
    const r = byCompany_(demoPipeline_(cfg).records, 'Mapleforge Learning');
    A.eq(r.ruleScore, 85);
    A.eq(r.status, STATUS.QUALIFIED);
  });
  add('Qualification', 'title matching ignores "of" and punctuation', function () {
    const r = byCompany_(demoPipeline_(testConfig_()).records, 'Parcelwise');
    A.includes(r.qualificationNotes, 'title');
    A.excludes(r.qualificationNotes, 'Missed: title');
  });
  add('Qualification', 'service suggestion follows SERVICE_RULES then default', function () {
    const cfg = testConfig_();
    A.eq(Qualification.suggestService({ industry: 'E-commerce' }, cfg), 'Conversion Optimization');
    A.eq(Qualification.suggestService({ industry: 'Robotics' }, cfg), cfg.DEFAULT_SERVICE);
  });

  // ---- Status machine ----
  add('StatusMachine', 'manual users cannot set automation-only statuses', function () {
    A.ok(!StatusMachine.check({ status: STATUS.IMPORTED }, STATUS.QUALIFIED, 'manual').ok);
    A.ok(StatusMachine.check({ status: STATUS.IMPORTED }, STATUS.QUALIFIED, 'system').ok);
    A.ok(!StatusMachine.check({ status: STATUS.APPROVED, draftId: 'x' }, STATUS.DRAFT_CREATED, 'manual').ok);
  });
  add('StatusMachine', 'disqualified and completed leads cannot be approved', function () {
    A.ok(!StatusMachine.check({ status: STATUS.DISQUALIFIED }, STATUS.APPROVED, 'manual').ok);
    A.ok(!StatusMachine.check({ status: STATUS.CLOSED }, STATUS.APPROVED, 'manual').ok);
    A.deepEq(StatusMachine.allowedTargets(STATUS.CLOSED, 'system'), []);
  });
  add('StatusMachine', 'approval requires valid email and outreach without blocking issues', function () {
    const base = { status: STATUS.QUALIFIED, contactEmail: 'a@b.example', emailSubject: 'Hi', emailBody: 'Body' };
    A.ok(StatusMachine.check(base, STATUS.APPROVED, 'manual').ok);
    A.ok(!StatusMachine.check(Object.assign({}, base, { emailBody: '' }), STATUS.APPROVED, 'manual').ok);
    A.ok(!StatusMachine.check(Object.assign({}, base, { contactEmail: 'bad' }), STATUS.APPROVED, 'manual').ok);
    A.ok(!StatusMachine.check(Object.assign({}, base, { emailBody: 'Hi {{first_name}},' }), STATUS.APPROVED, 'manual').ok, 'unresolved placeholder');
    A.ok(!StatusMachine.check(Object.assign({}, base, { emailBody: 'Hi [Your Name],' }), STATUS.APPROVED, 'manual').ok, 'bracket placeholder in CURRENT copy');
    A.ok(StatusMachine.check(Object.assign({}, base, { outreachIssues: 'UNRESOLVED_PLACEHOLDER: x' }), STATUS.APPROVED, 'manual').ok, 'stale stored flag does not block fixed copy');
    A.ok(StatusMachine.check(Object.assign({}, base, { outreachIssues: 'BANNED_PHRASE: x' }), STATUS.APPROVED, 'manual').ok, 'soft issues do not block');
  });
  add('StatusMachine', 'marking sent tracks touches and schedules follow-ups', function () {
    const r = { status: STATUS.DRAFT_CREATED, touchCount: 0 };
    A.ok(StatusMachine.apply(r, STATUS.SENT, 'manual', { now: TEST_NOW, followUpIntervals: [4, 7] }).ok);
    A.eq(r.touchCount, 1);
    A.eq(r.nextFollowUpAt.getTime(), Util.addDays(TEST_NOW, 4).getTime());
    r.status = STATUS.FOLLOW_UP_DUE;
    StatusMachine.apply(r, STATUS.SENT, 'manual', { now: TEST_NOW, followUpIntervals: [4, 7] });
    A.eq(r.nextFollowUpAt.getTime(), Util.addDays(TEST_NOW, 7).getTime());
    r.status = STATUS.FOLLOW_UP_DUE;
    StatusMachine.apply(r, STATUS.SENT, 'manual', { now: TEST_NOW, followUpIntervals: [4, 7] });
    A.eq(r.touchCount, 3);
    A.eq(r.nextFollowUpAt, '', 'sequence complete');
  });
  add('StatusMachine', 'discarding a draft clears draft fields so it can be recreated', function () {
    const r = { status: STATUS.DRAFT_CREATED, draftId: 'r-1', draftStage: 'initial', touchCount: 0, contactEmail: 'a@b.example', emailSubject: 's', emailBody: 'b' };
    A.ok(StatusMachine.apply(r, STATUS.APPROVED, 'manual', { now: TEST_NOW }).ok);
    A.eq(r.draftId, '');
    A.eq(r.draftStage, '');
    A.ok(!StatusMachine.check({ status: STATUS.DRAFT_CREATED, touchCount: 1, contactEmail: 'a@b.example', emailSubject: 's', emailBody: 'b' }, STATUS.APPROVED, 'manual').ok);
  });
  add('StatusMachine', 'reply and conversion are timestamped and stop follow-ups', function () {
    const r = { status: STATUS.SENT, nextFollowUpAt: TEST_NOW };
    StatusMachine.apply(r, STATUS.REPLIED, 'manual', { now: TEST_NOW });
    A.eq(r.nextFollowUpAt, '');
    A.ok(r.repliedAt instanceof Date);
    StatusMachine.apply(r, STATUS.CONVERTED, 'manual', { now: TEST_NOW });
    A.ok(r.convertedAt instanceof Date);
  });
  add('StatusMachine', 'next draft stage follows the number of emails sent', function () {
    A.eq(StatusMachine.nextDraftStage({ touchCount: 0 }), 'initial');
    A.eq(StatusMachine.nextDraftStage({ touchCount: 2 }), 'follow_up_2');
  });

  // ---- AI enrichment ----
  add('AI', 'prompt contains batch, IDs, ICP and schema but no contact names or emails', function () {
    const cfg = testConfig_();
    const recs = demoPipeline_(cfg).records;
    const sel = AiEnrichment.selectForBatch(recs, 10);
    const prompt = AiEnrichment.buildPrompt('B-TEST', sel, cfg);
    A.includes(prompt, 'B-TEST');
    sel.forEach(function (r) {
      A.includes(prompt, '"' + r.prospectId + '"');
      A.excludes(prompt, r.contactEmail, 'email leaked');
      A.excludes(prompt, r.contactName, 'name leaked');
    });
    A.includes(prompt, 'verified_facts');
    A.includes(prompt, cfg.SERVICES[0]);
    A.includes(prompt, 'Never invent facts');
  });
  add('AI', 'batch selection takes best scores first and respects batch size', function () {
    const sel = AiEnrichment.selectForBatch(demoPipeline_(testConfig_()).records, 10);
    A.eq(sel.length, 10);
    A.ok(sel.every(function (r) { return r.status === STATUS.QUALIFIED; }));
    A.ok(!sel.some(function (r) { return r.companyName === 'Mapleforge Learning'; }), 'lowest score left for next batch');
  });
  add('AI', 'parser extracts JSON from code fences and surrounding prose', function () {
    const p = AiEnrichment.parseResponse('Sure! Here you go:\n```json\n{"batch_id":"B-1","results":[{"prospect_id":"P-0001"}]}\n```\nLet me know.');
    A.ok(p.ok); A.eq(p.batchId, 'B-1'); A.eq(p.results.length, 1);
    const arr = AiEnrichment.parseResponse('[{"prospect_id":"P-1"},{"prospect_id":"P-2"}]');
    A.ok(arr.ok); A.eq(arr.results.length, 2);
  });
  add('AI', 'parser rejects malformed, truncated and empty responses with clear errors', function () {
    const t = AiEnrichment.parseResponse(demoMalformedAiResponse_());
    A.ok(!t.ok); A.includes(t.error.toLowerCase(), 'json');
    A.ok(!AiEnrichment.parseResponse('').ok);
    A.ok(!AiEnrichment.parseResponse('I cannot help with that.').ok);
    A.ok(!AiEnrichment.parseResponse('{"foo": 1}').ok);
    const bad = AiEnrichment.parseResponse('{"results": [ {"prospect_id": "P-1",} ]}');
    A.ok(!bad.ok); A.includes(bad.error, 'not valid JSON');
  });
  add('AI', 'result validation enforces types, ranges and enums', function () {
    const good = buildDemoAiResultForTest_();
    A.deepEq(AiEnrichment.validateResult(good).errors, []);
    A.eq(AiEnrichment.validateResult(Object.assign({}, good, { qualification_score: '82' })).value.qualification_score, 82);
    A.eq(AiEnrichment.validateResult(Object.assign({}, good, { confidence: 'High' })).value.confidence, 'high');
    A.ok(AiEnrichment.validateResult(Object.assign({}, good, { qualification_score: 'very high' })).errors.length);
    A.ok(AiEnrichment.validateResult(Object.assign({}, good, { qualification_score: 150 })).errors.length);
    A.ok(AiEnrichment.validateResult(Object.assign({}, good, { confidence: 'certain' })).errors.length);
    const missing = Object.assign({}, good); delete missing.email_body;
    A.includes(AiEnrichment.validateResult(missing).errors.join(' '), 'email_body');
  });
  add('AI', 'unsupported-claim detector flags invented figures and funding talk', function () {
    const r = { companyName: 'Gridnote', description: 'A planner.', employeeCount: 55, fundingStage: 'Series A' };
    A.ok(AiEnrichment.detectUnsupportedClaims('Congrats on your recent $8M Series A.', r).length >= 2);
    A.deepEq(AiEnrichment.detectUnsupportedClaims('With a team of 55 at Series A, time is limited.', r), []);
    A.ok(AiEnrichment.detectUnsupportedClaims('You grew 40% last year.', r).length === 1);
    A.ok(AiEnrichment.detectUnsupportedClaims('Since your investors backed you...', { fundingStage: '' }).length === 1);
    A.ok(AiEnrichment.detectUnsupportedClaims('Saw your recent launch.', r).length === 1);
  });
  add('AI', 'reconcile on demo sample: accepts valid, rejects malformed and unknown, flags risky', function () {
    const e = demoEnriched_(testConfig_());
    const o = function (company) {
      const id = byCompany_(e.records, company).prospectId;
      return e.outcomes.filter(function (x) { return x.prospectId === id; })[0];
    };
    A.eq(e.outcomes.filter(function (x) { return x.action === 'accept'; }).length, 9);
    A.eq(o('Ledgerly').action, 'reject');
    A.includes(o('Ledgerly').reasons.join(' '), 'qualification_score');
    A.eq(e.outcomes.filter(function (x) { return x.prospectId === 'P-0999'; })[0].action, 'reject');
    A.ok(Issues.hasAny(byCompany_(e.records, 'Gridnote').aiFlags, ['UNSUPPORTED_CLAIM']));
    A.ok(Issues.hasAny(byCompany_(e.records, 'Northbeam Payments').aiFlags, ['LOW_CONFIDENCE']));
    A.eq(byCompany_(e.records, 'BrightLoop Analytics').aiFlags, '', 'informational notes stay out of AI Flags');
    A.ok(byCompany_(e.records, 'BrightLoop Analytics').aiMissingInfo.length > 0, 'missing info still recorded');
    A.eq(byCompany_(e.records, 'Ledgerly').status, STATUS.AWAITING_AI, 'rejected result leaves prospect pending');
    A.eq(byCompany_(e.records, 'BrightLoop Analytics').status, STATUS.ENRICHED);
  });
  add('AI', 're-importing the same response is skipped (idempotent)', function () {
    const cfg = testConfig_();
    const e = demoEnriched_(cfg);
    const batches = {}; batches[e.batchId] = { batchId: e.batchId };
    const again = AiEnrichment.reconcile(e.parsed, e.records, batches, cfg);
    A.eq(again.outcomes.filter(function (x) { return x.action === 'accept'; }).length, 0);
    A.eq(again.outcomes.filter(function (x) { return x.action === 'skip'; }).length, 9);
  });
  add('AI', 'unknown batch, wrong batch and duplicate results are rejected', function () {
    const cfg = testConfig_();
    const e = demoEnriched_(cfg);
    A.ok(AiEnrichment.reconcile({ batchId: 'B-NOPE', results: [] }, e.records, { 'B-TEST': {} }, cfg).fatal);
    const pending = byCompany_(e.records, 'Ledgerly');
    const res = AiEnrichment.reconcile({ batchId: 'B-OTHER', results: [buildDemoAiResultForTest_(pending.prospectId)] },
      e.records, { 'B-TEST': {}, 'B-OTHER': {} }, cfg);
    A.includes(res.outcomes[0].reasons.join(' '), 'not part of batch');
    const dup = AiEnrichment.reconcile({ batchId: '', results: [buildDemoAiResultForTest_(pending.prospectId), buildDemoAiResultForTest_(pending.prospectId)] },
      e.records, { 'B-TEST': {} }, cfg);
    A.eq(dup.outcomes[0].action, 'accept');
    A.includes(dup.outcomes[1].reasons.join(' '), 'Duplicate');
  });
  add('AI', 'placeholder, contact-info and service checks produce flags', function () {
    const cfg = testConfig_();
    const v = AiEnrichment.validateResult(Object.assign(buildDemoAiResultForTest_(), {
      email_body: 'Hi [Name],\n\nEmail me at someone@else.example. {{favorite_color}}\n\n{{cta}}', recommended_service: 'Brand Design',
    })).value;
    const codes = AiEnrichment.assessReliability(v, { ruleScore: 90 }, cfg).map(function (f) { return f.code; });
    ['BRACKET_PLACEHOLDER', 'UNKNOWN_PLACEHOLDER', 'CONTAINS_CONTACT_INFO', 'SERVICE_NOT_OFFERED', 'NO_GREETING_PLACEHOLDER'].forEach(function (c) {
      A.ok(codes.indexOf(c) !== -1, 'expected flag ' + c);
    });
  });

  // ---- Outreach ----
  add('Outreach', 'render fills variables, applies fallbacks and reports missing values', function () {
    const r = Outreach.render('Hi {{first_name}}, {{industry|early-stage}} at {{company_name}}{{location_phrase}}. {{unknown_var}}', {
      first_name: 'Maya', industry: '', company_name: 'BrightLoop', location_phrase: '' });
    A.eq(r.text, 'Hi Maya, early-stage at BrightLoop. {{unknown_var}}');
    A.deepEq(r.missing, ['unknown_var']);
  });
  add('Outreach', 'template mode personalizes without AI', function () {
    const cfg = testConfig_({ OUTREACH_MODE: 'template' });
    const r = byCompany_(demoPipeline_(cfg).records, 'Mapleforge Learning');
    const c = Outreach.compose(r, cfg, defaultTemplates_());
    A.eq(c.mode, 'template');
    A.includes(c.body, 'Hi Omar,');
    A.includes(c.body, 'EdTech companies in Toronto.', 'spacing around optional phrases');
    A.includes(c.body, 'Mapleforge creates beginner coding courses');
    A.includes(c.body, cfg.SIGNATURE);
    A.excludes(c.subject + c.body, '{{');
    A.ok(!Issues.hasAny(Issues.format(c.issues), BLOCKING_OUTREACH_ISSUES));
  });
  add('Outreach', 'service-specific template is preferred over the default', function () {
    const t = Outreach.selectTemplate(defaultTemplates_(), 'initial', 'Conversion Optimization');
    A.eq(t.templateId, 'T-INITIAL-CRO');
    A.eq(Outreach.selectTemplate(defaultTemplates_(), 'initial', 'Web Development').templateId, 'T-INITIAL');
    A.eq(Outreach.selectTemplate(defaultTemplates_(), 'follow_up_9', ''), null);
  });
  add('Outreach', 'AI mode fills placeholders locally and appends the signature', function () {
    const cfg = testConfig_();
    const r = byCompany_(demoEnriched_(cfg).records, 'BrightLoop Analytics');
    const c = Outreach.compose(r, cfg, defaultTemplates_());
    A.eq(c.mode, 'ai');
    A.includes(c.body, 'Hi Maya,');
    A.includes(c.body, cfg.ORG_DESCRIPTION);
    A.includes(c.body, cfg.CALL_TO_ACTION);
    A.ok(c.body.slice(-cfg.SIGNATURE.length) === cfg.SIGNATURE, 'signature at the end');
    A.excludes(c.body, '{{');
  });
  add('Outreach', 'auto mode falls back to the template when the AI draft is flagged', function () {
    const cfg = testConfig_();
    const recs = demoEnriched_(cfg).records;
    const g = Outreach.compose(byCompany_(recs, 'Gridnote'), cfg, defaultTemplates_());
    A.eq(g.mode, 'template');
    A.excludes(g.body, '$8M');
    A.ok(Issues.hasAny(Issues.format(g.issues), ['AI_FALLBACK']));
    A.eq(Outreach.compose(byCompany_(recs, 'Northbeam Payments'), cfg, defaultTemplates_()).mode, 'template');
  });
  add('Outreach', 'linter catches unresolved placeholders, brackets, banned phrases and length', function () {
    const cfg = testConfig_({ EMAIL_MAX_WORDS: 10 });
    const codes = Outreach.lint('Hello [Name]', 'I hope this email finds you well. {{first_name}} one two three four five six seven eight', cfg, [])
      .map(function (i) { return i.code; });
    ['BRACKET_PLACEHOLDER', 'UNRESOLVED_PLACEHOLDER', 'BANNED_PHRASE', 'TOO_LONG'].forEach(function (c) { A.ok(codes.indexOf(c) !== -1, c); });
  });
  add('Outreach', 'unknown contact name uses the greeting fallback', function () {
    const cfg = testConfig_();
    A.eq(Outreach.buildVariables({ contactName: '', location: 'Remote' }, cfg).first_name, 'there');
    A.eq(Outreach.buildVariables({ contactName: '', location: 'Remote' }, cfg).location_phrase, '');
  });
  add('Outreach', 'hand-edited copy is never overwritten automatically', function () {
    const cfg = testConfig_();
    const r = byCompany_(demoPipeline_(cfg).records, 'Mapleforge Learning');
    const c = Outreach.compose(r, cfg, defaultTemplates_());
    Object.assign(r, { outreachMode: c.mode, emailSubject: c.subject, emailBody: c.body });
    A.ok(Outreach.isUntouchedTemplateCopy(r, cfg, defaultTemplates_()));
    r.emailBody += '\nP.S. Edited by hand.';
    A.ok(!Outreach.isUntouchedTemplateCopy(r, cfg, defaultTemplates_()));
    A.ok(!Outreach.needsOutreach(r, cfg, defaultTemplates_()));
  });

  // ---- Drafts ----
  add('Drafts', 'planner only drafts Approved / Follow-Up Due prospects, once per stage', function () {
    const cfg = testConfig_();
    const ok = approvedFixture_({ prospectId: 'P-1', status: STATUS.APPROVED, contactEmail: 'a@b.example', emailSubject: 'S', emailBody: 'B', touchCount: 0 });
    const done = approvedFixture_(Object.assign({}, ok, { prospectId: 'P-2', draftId: 'r-9', draftStage: 'initial' }));
    const qualified = approvedFixture_(Object.assign({}, ok, { prospectId: 'P-3', status: STATUS.QUALIFIED }));
    const plan = DraftPlanner.plan([ok, done, qualified], cfg, defaultTemplates_(), { live: false });
    A.eq(plan.length, 2);
    A.eq(plan[0].action, 'create');
    A.eq(plan[1].action, 'skip');
    A.includes(plan[1].reason, 'already exists');
  });
  add('Drafts', 'invalid recipients, placeholders and batch limit are enforced', function () {
    const cfg = testConfig_({ DRAFT_BATCH_LIMIT: 1 });
    const base = { status: STATUS.APPROVED, contactEmail: 'a@b.example', emailSubject: 'S', emailBody: 'B', touchCount: 0 };
    const plan = DraftPlanner.plan([
      Object.assign({}, base, { prospectId: 'P-1', contactEmail: 'nope' }),
      Object.assign({}, base, { prospectId: 'P-2', emailBody: 'Hi {{first_name}}' }),
      Object.assign({}, base, { prospectId: 'P-3' }),
      Object.assign({}, base, { prospectId: 'P-4' }),
    ].map(approvedFixture_), cfg, defaultTemplates_(), { live: false });
    A.deepEq(plan.map(function (p) { return p.action; }), ['skip', 'skip', 'create', 'skip']);
    A.includes(plan[3].reason, 'DRAFT_BATCH_LIMIT');
  });
  add('Drafts', 'synthetic records are blocked from live drafts but allowed in dry run', function () {
    const r = approvedFixture_({ prospectId: 'P-1', status: STATUS.APPROVED, contactEmail: 'a@b.example', emailSubject: 'S', emailBody: 'B', touchCount: 0, dataOrigin: 'Synthetic' });
    A.eq(DraftPlanner.plan([r], testConfig_(), defaultTemplates_(), { live: true })[0].action, 'skip');
    A.eq(DraftPlanner.plan([r], testConfig_(), defaultTemplates_(), { live: false })[0].action, 'create');
    A.eq(DraftPlanner.plan([r], testConfig_({ ALLOW_LIVE_DRAFTS_FOR_SYNTHETIC: true }), defaultTemplates_(), { live: true })[0].action, 'create');
  });
  add('Drafts', 'follow-up drafts use the follow-up template and reply-style subject', function () {
    const cfg = testConfig_();
    const r = { prospectId: 'P-1', status: STATUS.FOLLOW_UP_DUE, contactName: 'Priya Natarajan', contactEmail: 'priya@lumenledger.example',
      companyName: 'Lumen Ledger', emailSubject: 'An idea for Lumen Ledger', emailBody: 'Earlier email', touchCount: 1, firstSentAt: TEST_NOW,
      draftStage: 'initial', draftId: 'r-1', suggestedService: 'Web Development' };
    const p = DraftPlanner.plan([approvedFixture_(r)], cfg, defaultTemplates_(), { live: false })[0];
    A.eq(p.stage, 'follow_up_1');
    A.eq(p.action, 'create');
    A.eq(p.subject, 'Re: An idea for Lumen Ledger');
    A.includes(p.body, 'Hi Priya,');
  });
  add('Drafts', 'MIME builder encodes headers and blocks header injection', function () {
    const mime = Mime.build({ to: 'a@b.example\r\nBcc: evil@x.example', toName: 'Zoë "Q" <x>', subject: 'Café plans\nBcc: x@y.example', body: 'Line 1\nLine 2' });
    const headerBlock = mime.split('\r\n\r\n')[0];
    A.ok(!/\r\nBcc:/i.test(headerBlock), 'no injected Bcc header');
    A.includes(headerBlock, 'Subject: =?UTF-8?B?');
    A.includes(headerBlock, 'Content-Type: text/plain; charset=UTF-8');
    A.eq(headerBlock.split('\r\n').length, 5);
  });

  // ---- Dashboard ----
  add('Dashboard', 'funnel uses timestamps and rates are n/a without a denominator', function () {
    const m = Metrics.compute([
      { prospectId: 'P-1', status: STATUS.CONVERTED, ruleScore: 90, qualifiedAt: TEST_NOW, firstSentAt: TEST_NOW, repliedAt: TEST_NOW, convertedAt: TEST_NOW, dataOrigin: 'Real' },
      { prospectId: 'P-2', status: STATUS.SENT, ruleScore: 80, qualifiedAt: TEST_NOW, firstSentAt: TEST_NOW, dataOrigin: 'Real' },
      { prospectId: 'P-3', status: STATUS.DISQUALIFIED, ruleScore: 10, dataOrigin: 'Synthetic' },
    ], 'All data', TEST_NOW, {});
    A.eq(m.qualified, 2);
    A.eq(m.qualificationRate, 2 / 3);
    A.eq(m.responseRate, 0.5);
    A.eq(m.conversionRate, 0.5);
    A.eq(m.aiCompletionRate, null);
    A.eq(Metrics.compute([{ prospectId: 'P-3', status: 'Disqualified', dataOrigin: 'Synthetic' }], 'Real only', TEST_NOW, {}).total, 0);
  });

  // ---- Audit regressions (one or more per finding) ----
  add('Regression', 'safety booleans are strict: blank or misspelled DRY_RUN fails validation (fail closed)', function () {
    ['', 'TRU', 'maybe'].forEach(function (v) {
      const cfg = ConfigService.fromRawValues({ DRY_RUN: v });
      A.eq(cfg.DRY_RUN, null, 'parsed "' + v + '"');
      A.ok(ConfigService.validate(cfg).some(function (e) { return e.indexOf('DRY_RUN must be TRUE or FALSE') !== -1; }), 'error for "' + v + '"');
    });
    A.eq(ConfigService.fromRawValues({ DRY_RUN: false }).DRY_RUN, false);
    A.eq(ConfigService.fromRawValues({ DRY_RUN: 'FALSE' }).DRY_RUN, false);
    A.ok(ConfigService.validate(ConfigService.fromRawValues({ ALLOW_LIVE_DRAFTS_FOR_SYNTHETIC: 'yes please' })).length > 0);
  });
  add('Regression', 'data origin: any case accepted, unknown values rejected at import and refused for live drafts', function () {
    A.eq(Util.normalizeOrigin('synthetic'), 'Synthetic');
    A.eq(Util.normalizeOrigin(' REAL '), 'Real');
    A.eq(Util.normalizeOrigin(''), '');
    A.eq(Util.normalizeOrigin('demo'), null);
    const c = Ingestion.normalize({ companyName: 'Acme', dataOrigin: 'demo' }, testConfig_(), TEST_NOW);
    A.ok(c.fatal.some(function (i) { return i.code === 'INVALID_DATA_ORIGIN'; }));
    const base = { status: STATUS.APPROVED, contactEmail: 'a@b.example', emailSubject: 'S', emailBody: 'B', touchCount: 0 };
    const plan = DraftPlanner.plan([
      approvedFixture_(Object.assign({}, base, { prospectId: 'P-1', dataOrigin: 'synthetic' })),
      approvedFixture_(Object.assign({}, base, { prospectId: 'P-2', dataOrigin: 'demo' })),
      approvedFixture_(Object.assign({}, base, { prospectId: 'P-3', dataOrigin: '' })),
      approvedFixture_(Object.assign({}, base, { prospectId: 'P-4', dataOrigin: 'real' })),
    ], testConfig_(), defaultTemplates_(), { live: true });
    A.deepEq(plan.map(function (p) { return p.action; }), ['skip', 'skip', 'skip', 'create']);
    A.includes(plan[0].reason, 'Synthetic');
    A.includes(plan[1].reason, 'not Real or Synthetic');
  });
  add('Regression', 'a pasted "Approved" status without an approval record never yields a draft', function () {
    const r = { prospectId: 'P-1', status: STATUS.APPROVED, contactEmail: 'a@b.example', emailSubject: 'S', emailBody: 'B', touchCount: 0 };
    const p = DraftPlanner.plan([r], testConfig_(), defaultTemplates_(), { live: false })[0];
    A.eq(p.action, 'skip');
    A.includes(p.reason, 'No approval record');
    A.ok(!StatusMachine.check(r, STATUS.APPROVED, 'manual').ok, 're-approving in place is refused');
    A.ok(StatusMachine.check(r, STATUS.QUALIFIED, 'manual').ok, 'path back exists');
  });
  add('Regression', 'editing recipient or copy after approval invalidates it; re-approval re-validates current copy', function () {
    const r = { prospectId: 'P-1', status: STATUS.QUALIFIED, contactEmail: 'a@b.example', emailSubject: 'S', emailBody: 'Hi Ann,', touchCount: 0 };
    A.ok(StatusMachine.apply(r, STATUS.APPROVED, 'manual', { now: TEST_NOW }).ok);
    A.ok(Approval.isValid(r));
    r.emailBody = 'Hi [Your Name],';
    A.ok(!Approval.isValid(r));
    A.includes(DraftPlanner.plan([r], testConfig_(), defaultTemplates_(), { live: false })[0].reason, 'changed after approval');
    A.includes(StatusMachine.check(r, STATUS.APPROVED, 'manual').reason, 'BRACKET_PLACEHOLDER');
    r.emailBody = 'Hi Ann, edited.';
    const re = StatusMachine.apply(r, STATUS.APPROVED, 'manual', { now: TEST_NOW });
    A.ok(re.ok && !re.noop, 're-approval after a valid edit');
    A.ok(Approval.isValid(r));
    r.contactEmail = 'b@b.example';
    A.ok(!Approval.isValid(r), 'recipient change invalidates');
    StatusMachine.apply(r, STATUS.QUALIFIED, 'manual', { now: TEST_NOW });
    A.eq(r.approvalFingerprint, '', 'leaving Approved withdraws the approval');
  });
  add('Regression', 'draft-time check re-runs the blocking linter on current copy (stale flags ignored)', function () {
    const r = approvedFixture_({ prospectId: 'P-1', status: STATUS.APPROVED, contactEmail: 'a@b.example', emailSubject: 'S',
      emailBody: 'Hi [Your Name],', touchCount: 0, outreachIssues: '' });
    A.includes(DraftPlanner.plan([r], testConfig_(), defaultTemplates_(), { live: false })[0].reason, 'BRACKET_PLACEHOLDER');
  });
  add('Regression', 'uncertain Gmail outcome: row is held; only the user can confirm the draft or clear the marker', function () {
    const r = approvedFixture_({ prospectId: 'P-1', status: STATUS.APPROVED, contactEmail: 'a@b.example', emailSubject: 'S', emailBody: 'B',
      touchCount: 0, draftId: DRAFT_UNCERTAIN_PREFIX + 'R-1', draftStage: 'initial' });
    const p = DraftPlanner.plan([r], testConfig_(), defaultTemplates_(), { live: true })[0];
    A.eq(p.action, 'skip');
    A.includes(p.reason, 'Held');
    A.ok(StatusMachine.apply(r, STATUS.DRAFT_CREATED, 'manual', { now: TEST_NOW }).ok, 'user confirms draft exists');
    A.eq(r.draftId, 'confirmed-in-gmail-by-user');
    A.ok(!StatusMachine.check(approvedFixture_({ prospectId: 'P-2', status: STATUS.APPROVED, draftId: 'r-1' }), STATUS.DRAFT_CREATED, 'manual').ok,
      'manual Draft Created only allowed to resolve an uncertain marker');
    r.status = STATUS.APPROVED; r.draftId = '';
    A.eq(DraftPlanner.plan([r], testConfig_(), defaultTemplates_(), { live: false })[0].action, 'create', 'cleared marker -> eligible again');
  });
  add('Regression', 'follow-ups require a recorded send (pasted Follow-Up Due is ignored)', function () {
    const r = approvedFixture_({ prospectId: 'P-1', status: STATUS.FOLLOW_UP_DUE, contactEmail: 'a@b.example', emailSubject: 'S', emailBody: 'B', touchCount: 1 });
    A.includes(DraftPlanner.plan([r], testConfig_(), defaultTemplates_(), { live: false })[0].reason, 'no sent email');
  });
  add('Regression', 'plan fingerprint changes when any recipient or content changes', function () {
    const mk = function (body) {
      return DraftPlanner.plan([approvedFixture_({ prospectId: 'P-1', status: STATUS.APPROVED, contactEmail: 'a@b.example', emailSubject: 'S', emailBody: body, touchCount: 0 })],
        testConfig_(), defaultTemplates_(), { live: false });
    };
    A.eq(draftPlanFingerprint_(mk('B')), draftPlanFingerprint_(mk('B')));
    A.ok(draftPlanFingerprint_(mk('B')) !== draftPlanFingerprint_(mk('B2')));
  });
  add('Regression', 'prompt redacts emails, phones and the contact name from free text, but not years or sizes', function () {
    const cfg = testConfig_();
    const r = { prospectId: 'P-9', companyName: 'Acme', contactName: 'Jane Doe', contactEmail: 'jane@company.example', status: STATUS.QUALIFIED,
      description: 'Contact Jane Doe at jane@company.example or +1 (415) 555-0199. Founded 2019-2024, 1,200 users.', industry: 'SaaS', location: 'Austin' };
    const prompt = AiEnrichment.buildPrompt('B-T', [r], cfg);
    ['Jane Doe', 'jane@company.example', '555-0199'].forEach(function (x) { A.excludes(prompt, x, 'leaked ' + x); });
    A.includes(prompt, '2019-2024');
    A.includes(prompt, '1,200 users');
    A.eq(AiEnrichment.redactionCount([r]), 3);
  });

  add('Regression', 'closing/replying/converting withdraws approval; a pasted Follow-Up Due on a closed prospect is not drafted', function () {
    const r = approvedFixture_({ prospectId: 'P-1', status: STATUS.SENT, contactEmail: 'a@b.example', emailSubject: 'S', emailBody: 'B',
      touchCount: 1, firstSentAt: TEST_NOW, contactName: 'Ann Lee', companyName: 'Acme' });
    A.ok(StatusMachine.apply(r, STATUS.CLOSED, 'manual', { now: TEST_NOW }).ok);
    A.eq(r.approvalFingerprint, '');
    r.status = STATUS.FOLLOW_UP_DUE; // bulk paste
    const p = DraftPlanner.plan([r], testConfig_(), defaultTemplates_(), { live: false })[0];
    A.eq(p.action, 'skip');
    A.includes(p.reason, 'closure is recorded');
    // Even with an approval record restored, recorded lifecycle end still blocks.
    approvedFixture_(r);
    A.includes(DraftPlanner.plan([r], testConfig_(), defaultTemplates_(), { live: false })[0].reason, 'closure is recorded');
    ['Replied', 'Converted', 'Disqualified'].forEach(function (s) {
      const x = approvedFixture_({ prospectId: 'P-2', status: s === 'Disqualified' ? STATUS.ENRICHED : STATUS.SENT, contactEmail: 'a@b.example', emailSubject: 'S', emailBody: 'B' });
      StatusMachine.apply(x, s, 'manual', { now: TEST_NOW });
      A.eq(x.approvalFingerprint, '', s + ' withdraws approval');
    });
  });
  add('Regression', 'follow-up row with a changed recipient can be re-approved in place (status and history kept)', function () {
    const r = approvedFixture_({ prospectId: 'P-1', status: STATUS.FOLLOW_UP_DUE, contactEmail: 'a@b.example', emailSubject: 'S', emailBody: 'B',
      touchCount: 1, firstSentAt: TEST_NOW, contactName: 'Ann Lee', companyName: 'Acme', draftStage: 'initial', draftId: 'r-1' });
    r.contactEmail = 'ann@b.example';
    A.includes(DraftPlanner.plan([r], testConfig_(), defaultTemplates_(), { live: false })[0].reason, 'changed after approval');
    const res = StatusMachine.apply(r, STATUS.APPROVED, 'manual', { now: TEST_NOW });
    A.ok(res.ok && !res.noop, res.reason);
    A.eq(r.status, STATUS.FOLLOW_UP_DUE);
    A.eq(r.touchCount, 1);
    const p = DraftPlanner.plan([r], testConfig_(), defaultTemplates_(), { live: false })[0];
    A.eq(p.action, 'create');
    A.eq(p.stage, 'follow_up_1');
    r.contactEmail = 'bad-address';
    A.ok(!StatusMachine.check(r, STATUS.APPROVED, 'manual').ok, 're-approval still validates the recipient');
  });

  // ---- End-to-end (pure) ----
  add('Workflow', 'end-to-end in memory: import -> qualify -> AI -> outreach -> approve -> dry-run plan', function () {
    const cfg = testConfig_();
    const e = demoEnriched_(cfg);
    const templates = defaultTemplates_();
    e.records.forEach(function (r) {
      if (!Outreach.needsOutreach(r, cfg, templates)) return;
      const c = Outreach.compose(r, cfg, templates);
      if (c.skipReason) return;
      Object.assign(r, { outreachMode: c.mode, templateId: c.templateId, emailSubject: c.subject, emailBody: c.body, outreachIssues: Issues.format(c.issues) });
    });
    const withCopy = e.records.filter(function (r) { return !Util.isBlank(r.emailBody) && r.dataIssues !== undefined && r.prospectId >= 'P-0003'; });
    A.eq(withCopy.length, 10, '9 enriched + 1 qualified-only');
    A.eq(withCopy.filter(function (r) { return r.outreachMode === 'ai'; }).length, 7);
    withCopy.forEach(function (r) { A.ok(StatusMachine.apply(r, STATUS.APPROVED, 'manual', { now: TEST_NOW }).ok, 'approve ' + r.prospectId); });
    const p1 = byCompany_(e.records, 'Lumen Ledger');
    A.ok(StatusMachine.apply(p1, STATUS.FOLLOW_UP_DUE, 'system', { now: TEST_NOW }).ok);
    const plan = DraftPlanner.plan(e.records, cfg, templates, { live: false });
    A.eq(plan.filter(function (p) { return p.action === 'create'; }).length, 11, '10 initial + 1 follow-up');
    A.ok(plan.every(function (p) { return p.body.indexOf('{{') === -1; }), 'no unresolved placeholders in any draft');
  });

  return T;
}

/** A valid AI result object for tests. */
function buildDemoAiResultForTest_(id) {
  return {
    prospect_id: id || 'P-0003', company_summary: 'A company.', qualification_score: 70, qualification_rationale: 'Fits.',
    potential_opportunity: 'Possibly content.', recommended_service: 'Marketing Strategy', outreach_angle: 'Angle.',
    verified_facts: ['Fact'], inferred_points: ['Guess'], confidence: 'medium', missing_information: [],
    email_subject: 'Subject', email_body: 'Hi {{first_name}},\n\nBody.\n\n{{cta}}',
  };
}

/** Runs every test. @return {{passed, failed, durationMs, results}} */
function runTestSuite_() {
  const started = new Date().getTime();
  const results = [];
  testCases_().forEach(function (tc) {
    const t0 = new Date().getTime();
    try {
      Clock.freeze(TEST_NOW);
      tc.fn();
      results.push({ suite: tc.suite, name: tc.name, result: 'PASS', durationMs: new Date().getTime() - t0, message: '' });
    } catch (e) {
      results.push({ suite: tc.suite, name: tc.name, result: 'FAIL', durationMs: new Date().getTime() - t0, message: e.message });
    } finally {
      Clock.freeze(null);
    }
  });
  const failed = results.filter(function (r) { return r.result !== 'PASS'; }).length;
  return { passed: results.length - failed, failed: failed, durationMs: new Date().getTime() - started, results: results };
}

function writeTestResults_(ss, res) {
  const sheet = ss.getSheetByName(SHEETS.TESTS) || ss.insertSheet(SHEETS.TESTS);
  sheet.clear();
  const rows = [TEST_RESULT_SCHEMA.map(function (c) { return c[1]; })].concat(res.results.map(function (r) {
    return [r.suite, r.name, r.result, r.durationMs, r.message];
  }));
  ensureSheetSize_(sheet, rows.length + 2, 5);
  sheet.getRange(1, 1, rows.length, 5).setValues(rows);
  sheet.getRange(rows.length + 2, 1).setValue('Run at ' + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm') +
    ': ' + res.passed + ' passed, ' + res.failed + ' failed, ' + res.durationMs + ' ms.');
  sheet.getRange(1, 1, 1, 5).setFontWeight('bold').setBackground('#1f2937').setFontColor('#ffffff');
  sheet.setFrozenRows(1);
  sheet.setColumnWidth(1, 120); sheet.setColumnWidth(2, 520); sheet.setColumnWidth(5, 420);
}
