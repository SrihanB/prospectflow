/**
 * Menu.gs
 * UI layer only: menu, simple triggers, dialogs and user-facing messages.
 * Every handler delegates to an orchestrator (importProspects_, qualifyProspects_, ...)
 * that has no UI dependency, so the same logic is exercised by the automated tests.
 *
 * Functions called from the menu or from dialogs (google.script.run) must be public,
 * i.e. their names must NOT end with an underscore.
 */

function onOpen() {
  const ui = SpreadsheetApp.getUi();
  ui.createMenu(APP.MENU_TITLE)
    .addItem('1. Import & Validate Prospects', 'menuImport')
    .addItem('2. Run Lead Qualification', 'menuQualify')
    .addItem('3. Generate AI Batch Prompt', 'menuGenerateAiPrompt')
    .addItem('4. Import AI Results', 'menuImportAiResults')
    .addItem('5. Generate Outreach', 'menuGenerateOutreach')
    .addItem('6. Preview Outreach (selected row)', 'menuPreviewOutreach')
    .addItem('7. Approve Selected Prospects', 'menuApproveSelected')
    .addItem('8. Create Gmail Drafts', 'menuCreateDrafts')
    .addSeparator()
    .addSubMenu(ui.createMenu('Pipeline')
      .addItem('Mark Selected as Sent', 'menuMarkSent')
      .addItem('Mark Selected as Replied', 'menuMarkReplied')
      .addItem('Mark Selected as Converted', 'menuMarkConverted')
      .addItem('Mark Selected as Closed', 'menuMarkClosed')
      .addSeparator()
      .addItem('Refresh Follow-Ups', 'menuRefreshFollowUps')
      .addItem('Re-qualify Selected Rows', 'menuRequalifySelected')
      .addItem('Regenerate Outreach for Selected Rows', 'menuRegenerateOutreachSelected')
      .addItem('Preview Gmail Drafts (always dry run)', 'menuPreviewDrafts')
      .addSeparator()
      .addItem('Show Latest AI Prompt', 'menuShowLatestPrompt')
      .addItem('Release Pending AI Requests', 'menuReleasePendingAi'))
    .addItem('Refresh Dashboard', 'menuRefreshDashboard')
    .addSeparator()
    .addSubMenu(ui.createMenu('Setup & Demo')
      .addItem('Initialize Workspace', 'menuInitialize')
      .addItem('Run Full Demo (dry run)', 'menuRunDemo')
      .addItem('Load Demo Data only', 'menuLoadDemo')
      .addItem('Reset Demo Data', 'menuResetDemo')
      .addSeparator()
      .addItem('Run Validation Tests', 'menuRunTests')
      .addItem('About ProspectFlow', 'menuAbout'))
    .addToUi();
}

/** Simple trigger: validates Status dropdown changes on the Pipeline sheet. */
function onEdit(e) {
  try { handlePipelineEdit_(e); } catch (err) { console.error('onEdit guard: ' + err.message); }
}

// ---------------- UI helpers ----------------

function ui_() { return SpreadsheetApp.getUi(); }

function showError_(title, e) {
  const isUser = e instanceof UserError || (e && e.name === 'UserError');
  if (!isUser) {
    console.error(e && e.stack ? e.stack : e);
    try {
      const run = Runs.start('error');
      run.error('UI', title + ': ' + (e && e.message), '', { stack: Util.truncate(e && e.stack, 1500) });
      run.finish(SpreadsheetApp.getActiveSpreadsheet(), 'Error', title + ' failed: ' + (e && e.message));
    } catch (ignored) { /* never mask the original error */ }
  }
  ui_().alert(title, isUser ? e.message : 'Unexpected error: ' + (e && e.message) + '\n\nDetails were written to the Logs sheet. See docs/TROUBLESHOOTING.md.', ui_().ButtonSet.OK);
}

/** Runs fn(ss) with error handling and refreshes the dashboard afterwards. */
function runUiAction_(title, fn, opts) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  try {
    ss.toast('Working...', title, 3);
    const result = fn(ss);
    if (!opts || opts.refresh !== false) {
      try { refreshDashboard_(ss); } catch (e) { console.warn('Dashboard refresh failed: ' + e.message); }
    }
    return result;
  } catch (e) {
    showError_(title, e);
    return null;
  }
}

function summaryLine_(s) {
  return s.summary + '\n\nProcessed ' + s.processed + ' record(s) in ' + (s.durationMs / 1000).toFixed(1) + 's' +
    (s.stoppedEarly ? '\n\nStopped early to stay within the time limit - run the action again to continue.' : '') +
    '\nDetails: Logs sheet (run ' + s.runId + ').';
}

function alertSummary_(title, s) { if (s) ui_().alert(title, summaryLine_(s), ui_().ButtonSet.OK); }

function confirm_(title, message) {
  return ui_().alert(title, message, ui_().ButtonSet.YES_NO) === ui_().Button.YES;
}

/** Opens an HTML dialog, injecting a JSON payload safely (no HTML/script injection). */
function showDialog_(file, title, payload, width, height) {
  const json = JSON.stringify(payload || {}).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  const html = HtmlService.createHtmlOutputFromFile(file).getContent().replace('__PAYLOAD__', json);
  const out = HtmlService.createHtmlOutput(html).setWidth(width || 900).setHeight(height || 600);
  ui_().showModalDialog(out, title);
}

/** Generic report: {intro, notice, sections: [{heading, columns, rows} | {heading, text} | {heading, emails}]} */
function showReport_(title, report) { showDialog_('ReportDialog', title, report, 980, 640); }

// ---------------- Workflow actions ----------------

function menuImport() {
  const s = runUiAction_('Import & Validate', importProspects_);
  alertSummary_('Import & Validate', s);
}

function menuQualify() {
  const s = runUiAction_('Lead Qualification', function (ss) { return qualifyProspects_(ss); });
  alertSummary_('Lead Qualification', s);
}

function menuGenerateAiPrompt() {
  const res = runUiAction_('Generate AI Batch Prompt', generateAiBatch_);
  if (!res) return;
  if (!res.count) {
    ui_().alert('Generate AI Batch Prompt', 'No Qualified prospects are waiting for AI enrichment.' +
      (res.pendingElsewhere ? '\n\n' + res.pendingElsewhere + ' prospect(s) are already Awaiting AI Enrichment. Use Pipeline > Show Latest AI Prompt to copy that prompt again.' : ''), ui_().ButtonSet.OK);
    return;
  }
  showDialog_('PromptDialog', 'AI batch ' + res.batchId, { batchId: res.batchId, count: res.count, prompt: res.prompt, redactions: res.redactions }, 900, 640);
}

function menuShowLatestPrompt() {
  runUiAction_('Show Latest AI Prompt', function (ss) {
    const b = latestPendingBatch_(ss);
    if (!b) { ui_().alert('No AI batch is awaiting a response.'); return; }
    showDialog_('PromptDialog', 'AI batch ' + b.batchId, { batchId: b.batchId, count: Number(b.requested) || 0, prompt: b.prompt }, 900, 640);
  }, { refresh: false });
}

function menuImportAiResults() { openAiImportDialog(); }

/** Public: also called from the prompt dialog's "Next: import results" button. */
function openAiImportDialog() {
  showDialog_('ImportDialog', 'Import AI results', { demoAvailable: true }, 900, 660);
}

/** Called from ImportDialog via google.script.run. Never throws to the client. */
function importAiResultsFromDialog(text) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  try {
    const res = importAiResults_(ss, text);
    try { refreshDashboard_(ss); } catch (e) { console.warn(e.message); }
    return { ok: res.ok, error: res.error, accepted: res.accepted || 0, rejected: res.rejected || 0, skipped: res.skipped || 0,
      flagged: res.flagged || 0, outcomes: res.outcomes || [], runId: res.summary.runId };
  } catch (e) {
    return { ok: false, error: e.message, outcomes: [] };
  }
}

/** Demo helper for ImportDialog: sample AI response for the prospects currently awaiting enrichment. */
function getSampleAiResponse() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const records = Table.open(ss.getSheetByName(SHEETS.PIPELINE), PIPELINE_SCHEMA).records();
  const b = latestPendingBatch_(ss);
  return buildDemoAiResponse_(records, b ? Util.str(b.batchId) : '');
}

function getMalformedSampleAiResponse() { return demoMalformedAiResponse_(); }

function menuGenerateOutreach() {
  const s = runUiAction_('Generate Outreach', function (ss) { return generateOutreach_(ss); });
  alertSummary_('Generate Outreach', s);
}

function menuPreviewOutreach() {
  runUiAction_('Preview Outreach', function (ss) {
    const rows = selectedPipelineRows_(ss);
    const cfg = ConfigService.load(ss);
    const templates = TemplateRepo.load(ss);
    const recs = Table.open(ss.getSheetByName(SHEETS.PIPELINE), PIPELINE_SCHEMA).records()
      .filter(function (r) { return rows.indexOf(r._row) !== -1 && r.prospectId; }).slice(0, 10);
    if (!recs.length) throw new UserError('Select one or more prospect rows on the Pipeline sheet.');
    const emails = recs.map(function (r) {
      let subject = Util.str(r.emailSubject), body = Util.str(r.emailBody), issues = Util.str(r.outreachIssues), note = 'Stored copy (what will be drafted).';
      if (!body) {
        const c = Outreach.compose(r, cfg, templates);
        if (c.skipReason) { subject = ''; body = c.skipReason; issues = ''; note = 'Not generated yet.'; }
        else { subject = c.subject; body = c.body; issues = Issues.format(c.issues); note = 'Preview only - not saved. Run Generate Outreach to save it.'; }
      }
      return {
        heading: r.prospectId + ' - ' + r.companyName + ' (' + r.status + ')',
        to: (r.contactName ? r.contactName + ' <' + r.contactEmail + '>' : r.contactEmail) || '(no email)',
        subject: subject, body: body, issues: issues, note: note,
        facts: Util.str(r.aiVerifiedFacts), inferred: Util.str(r.aiInferred), flags: Util.str(r.aiFlags),
      };
    });
    showReport_('Outreach preview', { intro: 'Review before approving. Edit the Email Subject / Email Body cells on the Pipeline to change the copy.', sections: [{ heading: 'Emails', emails: emails }] });
  }, { refresh: false });
}

function transitionSelected_(target, title) {
  const res = runUiAction_(title, function (ss) { return transitionRows_(ss, selectedPipelineRows_(ss), target, 'manual'); });
  if (!res) return;
  if (res.rejected.length) {
    showReport_(title, {
      intro: res.summary.summary,
      sections: [{ heading: 'Not changed', columns: ['Prospect', 'Reason'], rows: res.rejected.map(function (x) { return [x.prospectId, x.reason]; }) }],
    });
  } else {
    SpreadsheetApp.getActiveSpreadsheet().toast(res.summary.summary, title, 6);
  }
}

function menuApproveSelected() { transitionSelected_(STATUS.APPROVED, 'Approve Selected'); }
function menuMarkSent() { transitionSelected_(STATUS.SENT, 'Mark as Sent'); }
function menuMarkReplied() { transitionSelected_(STATUS.REPLIED, 'Mark as Replied'); }
function menuMarkConverted() { transitionSelected_(STATUS.CONVERTED, 'Mark as Converted'); }
function menuMarkClosed() { transitionSelected_(STATUS.CLOSED, 'Mark as Closed'); }

function draftReport_(res) {
  const rows = res.items.map(function (i) { return [i.prospectId, i.company, i.to, i.stage, i.action, i.subject, i.reason || i.draftId || '']; });
  const emails = res.items.filter(function (i) { return i.action === 'would create' || i.action === 'created'; }).map(function (i) {
    return { heading: i.prospectId + ' - ' + i.company + ' [' + i.stage + ']' + (i.dataOrigin === DATA_ORIGIN.SYNTHETIC ? ' (synthetic)' : ''),
      to: i.to, subject: i.subject, body: i.body, note: i.action === 'created' ? 'Draft ' + i.draftId + ' created in Gmail.' : 'Would be created (dry run).' };
  });
  return {
    intro: res.summary.summary,
    notice: res.mode === 'dry-run' ? 'DRY RUN - no Gmail drafts were created and nothing was sent.' : 'Drafts were created in your Gmail Drafts folder. Nothing was sent.',
    sections: [
      { heading: 'Plan', columns: ['Prospect', 'Company', 'To', 'Stage', 'Action', 'Subject', 'Note'], rows: rows.length ? rows : [['-', 'No prospects are Approved or Follow-Up Due.', '', '', '', '', '']] },
      { heading: 'Draft contents', emails: emails },
    ],
  };
}

function menuPreviewDrafts() {
  const res = runUiAction_('Preview Gmail Drafts', function (ss) { return createDrafts_(ss, { live: false }); });
  if (res) showReport_('Gmail drafts - dry run', draftReport_(res));
}

function menuCreateDrafts() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let cfg;
  try { cfg = ConfigService.load(ss); } catch (e) { showError_('Create Gmail Drafts', e); return; }
  if (cfg.DRY_RUN !== false) { menuPreviewDrafts(); return; }
  let preview;
  try { preview = previewLiveDraftPlan_(ss); } catch (e) { showError_('Create Gmail Drafts', e); return; }
  if (!preview.count) { menuPreviewDrafts(); return; }
  if (!confirm_('Create Gmail drafts', 'Create ' + preview.count + ' REAL draft(s) in your Gmail account?\n\nDrafts are NOT sent. You review and send each one yourself from Gmail.\n' +
    'If anything in the plan changes before it runs, nothing is created and you will be asked again.')) return;
  const res = runUiAction_('Create Gmail Drafts', function (s) {
    return createDrafts_(s, { live: true, confirmed: true, planFingerprint: preview.fingerprint });
  });
  if (res) showReport_('Gmail drafts', draftReport_(res));
}

function menuRefreshFollowUps() {
  const s = runUiAction_('Refresh Follow-Ups', refreshFollowUps_);
  if (s) SpreadsheetApp.getActiveSpreadsheet().toast(s.summary, 'Follow-ups', 6);
}

function menuRequalifySelected() {
  const s = runUiAction_('Re-qualify Selected', function (ss) { return qualifyProspects_(ss, { rows: selectedPipelineRows_(ss) }); });
  alertSummary_('Re-qualify Selected', s);
}

function menuRegenerateOutreachSelected() {
  if (!confirm_('Regenerate outreach', 'Overwrite the Email Subject and Email Body of the selected rows (Qualified or Enriched only)? Manual edits will be lost.')) return;
  const s = runUiAction_('Regenerate Outreach', function (ss) { return generateOutreach_(ss, { rows: selectedPipelineRows_(ss) }); });
  alertSummary_('Regenerate Outreach', s);
}

function menuReleasePendingAi() {
  if (!confirm_('Release pending AI requests', 'Move every prospect in "Awaiting AI Enrichment" back to "Qualified"? Use this if a prompt was lost. You can generate a new prompt afterwards.')) return;
  const s = runUiAction_('Release Pending AI Requests', releasePendingAi_);
  alertSummary_('Release Pending AI Requests', s);
}

function menuRefreshDashboard() {
  const m = runUiAction_('Refresh Dashboard', refreshDashboard_, { refresh: false });
  if (m) SpreadsheetApp.getActiveSpreadsheet().toast('Dashboard refreshed (' + m.scope + ', ' + m.total + ' prospects).', APP.NAME, 4);
}

// ---------------- Setup & demo ----------------

function menuInitialize() {
  const s = runUiAction_('Initialize Workspace', initializeWorkspace_, { refresh: false });
  if (s) ui_().alert('Workspace ready', s.summary + '\n\nNext: read the "Start Here" tab, or try ProspectFlow > Setup & Demo > Run Full Demo (dry run).', ui_().ButtonSet.OK);
}

function menuLoadDemo() {
  if (!confirm_('Load demo data', 'Load ~28 fictional prospects into Raw Imports? All demo records are marked Synthetic and DRY_RUN will be set to TRUE.')) return;
  const s = runUiAction_('Load Demo Data', loadDemoData_);
  alertSummary_('Load Demo Data', s);
}

function menuResetDemo() {
  if (!confirm_('Reset demo data', 'Delete every row marked Synthetic from Pipeline and Raw Imports? Real data is never touched.')) return;
  const s = runUiAction_('Reset Demo Data', resetDemoData_);
  alertSummary_('Reset Demo Data', s);
}

function menuRunDemo() {
  if (!confirm_('Run full demo', 'This will reset any previous demo data, load ~28 fictional prospects and run every step in DRY RUN mode. No emails or drafts are created. Continue?')) return;
  const report = runUiAction_('Run Full Demo', runFullDemo_);
  if (report) showReport_('Demo complete (dry run)', report);
}

function menuRunTests() {
  const res = runUiAction_('Run Validation Tests', function (ss) {
    const r = runTestSuite_();
    writeTestResults_(ss, r);
    return r;
  }, { refresh: false });
  if (!res) return;
  const failed = res.results.filter(function (t) { return t.result !== 'PASS'; });
  showReport_('Validation tests', {
    intro: res.passed + ' passed, ' + res.failed + ' failed in ' + res.durationMs + ' ms. Tests use in-memory data only; your sheets were not modified (results are also written to the "' + SHEETS.TESTS + '" tab).',
    notice: res.failed ? 'Some tests failed - see below.' : '',
    sections: [{ heading: failed.length ? 'Failures' : 'All tests', columns: ['Suite', 'Test', 'Result', 'ms', 'Message'],
      rows: (failed.length ? failed : res.results).map(function (t) { return [t.suite, t.name, t.result, t.durationMs, t.message]; }) }],
  });
}

function menuAbout() {
  ui_().alert(APP.NAME + ' v' + APP.VERSION,
    'AI-assisted startup prospecting & outreach automation built on Google Sheets + Apps Script.\n\n' +
    'Zero paid services: AI enrichment is copy/paste with your own Claude or ChatGPT subscription. ' +
    'Emails are never sent automatically; drafts are created only after explicit approval.\n\n' +
    'Source, documentation and troubleshooting: see the GitHub repository README.', ui_().ButtonSet.OK);
}
