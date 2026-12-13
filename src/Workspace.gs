/**
 * Workspace.gs
 * Creates and repairs the spreadsheet "application": tabs, headers, validation,
 * formatting, default config and templates.
 *
 * Idempotent by design: running Initialize Workspace again never deletes data or
 * overwrites user settings. It only adds what is missing and refreshes formatting.
 */

/** Tab order. A function (not a top-level const) so it never depends on file load order. */
function sheetOrder_() {
  return [SHEETS.START, SHEETS.DASHBOARD, SHEETS.PIPELINE, SHEETS.RAW, SHEETS.AI, SHEETS.TEMPLATES, SHEETS.CONFIG, SHEETS.LOGS, SHEETS.RUNS];
}

const STATUS_COLORS = Object.freeze({
  'Imported': '#f3f4f6', 'Needs Review': '#fef3c7', 'Qualified': '#dbeafe', 'Disqualified': '#e5e7eb',
  'Awaiting AI Enrichment': '#ede9fe', 'Enriched': '#e0e7ff', 'Approved': '#ccfbf1', 'Draft Created': '#cffafe',
  'Sent': '#dcfce7', 'Follow-Up Due': '#ffedd5', 'Replied': '#bbf7d0', 'Converted': '#86efac', 'Closed': '#d1d5db',
  'Error': '#fee2e2',
});

const GROUP_HEADER_COLORS = Object.freeze({ core: '#1f2937', ai: '#4c1d95', track: '#065f46', system: '#6b7280' });

function getOrCreateSheet_(ss, name) {
  return ss.getSheetByName(name) || ss.insertSheet(name);
}

/**
 * Makes sure every schema header exists on row 1. Blank sheet -> writes all headers at
 * startCol. Existing sheet -> appends only missing headers to the right.
 * @return {number} headers added
 */
function ensureHeaders_(sheet, schema, startCol) {
  const start = startCol || 1;
  const lastCol = sheet.getLastColumn();
  const existing = lastCol ? sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(Util.str) : [];
  const headers = schema.map(function (c) { return c[1]; });
  if (!existing.some(Boolean)) {
    ensureSheetSize_(sheet, 2, start + headers.length - 1);
    sheet.getRange(1, start, 1, headers.length).setValues([headers]);
    return headers.length;
  }
  const missing = headers.filter(function (h) { return existing.indexOf(h) === -1; });
  if (missing.length) {
    ensureSheetSize_(sheet, 2, lastCol + missing.length);
    sheet.getRange(1, lastCol + 1, 1, missing.length).setValues([missing]);
  }
  return missing.length;
}

function styleHeaderRow_(sheet, width, color) {
  sheet.getRange(1, 1, 1, width).setFontWeight('bold').setFontColor('#ffffff').setBackground(color || '#1f2937')
    .setVerticalAlignment('middle').setWrap(true);
  sheet.setFrozenRows(1);
  sheet.setRowHeight(1, 36);
}

function setupPipelineSheet_(ss) {
  const sheet = getOrCreateSheet_(ss, SHEETS.PIPELINE);
  ensureHeaders_(sheet, PIPELINE_SCHEMA);
  const table = Table.open(sheet, PIPELINE_SCHEMA);
  styleHeaderRow_(sheet, table.width);
  sheet.setFrozenColumns(3);
  const maxRows = sheet.getMaxRows();
  const wide = { companyName: 180, qualificationNotes: 260, description: 260, dataIssues: 220, emailSubject: 220,
    emailBody: 320, aiSummary: 260, aiRationale: 260, aiOpportunity: 240, aiAngle: 220, aiBody: 320, aiFlags: 240,
    outreachIssues: 220, contactEmail: 210, notes: 200, lastError: 220 };
  PIPELINE_SCHEMA.forEach(function (col) {
    const c = table.columnOf(col[0]);
    if (c === -1) return;
    sheet.getRange(1, c).setBackground(GROUP_HEADER_COLORS[col[2]] || '#1f2937');
    sheet.setColumnWidth(c, wide[col[0]] || (col[2] === 'system' ? 140 : 120));
    if (col[2] === 'system') sheet.hideColumns(c);
  });
  if (maxRows > 1) {
    sheet.getRange(2, 1, maxRows - 1, table.width).setWrapStrategy(SpreadsheetApp.WrapStrategy.CLIP).setVerticalAlignment('top');
    // Fixed height: cells with line breaks (email bodies) otherwise make rows grow very tall.
    sheet.setRowHeightsForced(2, maxRows - 1, 21);
    const statusCol = table.columnOf('status');
    const statusRange = sheet.getRange(2, statusCol, maxRows - 1, 1);
    statusRange.setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(STATUS_ORDER.slice(), true)
      .setAllowInvalid(false).setHelpText('Changes are validated against the pipeline rules. Invalid moves are reverted.').build());
    const rules = STATUS_ORDER.map(function (s) {
      return SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo(s).setBackground(STATUS_COLORS[s]).setRanges([statusRange]).build();
    });
    sheet.setConditionalFormatRules(rules);
    ['dateImported', 'nextFollowUpAt'].forEach(function (k) {
      const c = table.columnOf(k);
      if (c !== -1) sheet.getRange(2, c, maxRows - 1, 1).setNumberFormat('yyyy-mm-dd');
    });
  }
  sheet.getRange(1, table.columnOf('status')).setNote('Use the dropdown or ProspectFlow > Pipeline menu. Moves are checked against the pipeline rules; invalid moves are reverted automatically.');
  sheet.getRange(1, table.columnOf('aiBatchId')).setNote('Purple columns: AI enrichment results (imported from your Claude/ChatGPT response).');
  sheet.getRange(1, table.columnOf('outreachMode')).setNote('Green columns: outreach copy and tracking. You can edit Email Subject / Email Body before approving.');
  return sheet;
}

function setupRawSheet_(ss) {
  const sheet = getOrCreateSheet_(ss, SHEETS.RAW);
  const lastCol = sheet.getLastColumn();
  const sys = RAW_SYSTEM_SCHEMA.map(function (c) { return c[1]; });
  const current = lastCol ? sheet.getRange(1, 1, 1, Math.min(lastCol, sys.length)).getValues()[0].map(Util.str) : [];
  const matches = sys.every(function (h, i) { return current[i] === h; });
  if (!matches) {
    if (current.some(Boolean)) {
      throw new UserError('"' + SHEETS.RAW + '" has data in columns A-D. Columns A-D are reserved for import status; move your export so it starts at cell E1, then run Initialize Workspace again.');
    }
    ensureSheetSize_(sheet, 2, sys.length + 1);
    sheet.getRange(1, 1, 1, sys.length).setValues([sys]);
  }
  sheet.getRange(1, 1, 1, sys.length).setFontWeight('bold').setFontColor('#ffffff').setBackground('#6b7280');
  sheet.setFrozenRows(1);
  sheet.setColumnWidths(1, 4, 130);
  sheet.setColumnWidth(4, 260);
  sheet.getRange(1, RAW_DATA_START_COL).setNote('Paste your Apollo CSV export (or any prospect list) here, INCLUDING its header row, starting at this cell (E1). ' +
    'For later batches, paste new rows underneath. Columns A-D are filled in by ProspectFlow - rows already processed are never re-imported.');
  const width = Math.max(sheet.getLastColumn(), RAW_DATA_START_COL);
  if (width >= RAW_DATA_START_COL && sheet.getRange(1, RAW_DATA_START_COL).getValue() !== '') {
    sheet.getRange(1, RAW_DATA_START_COL, 1, width - RAW_DATA_START_COL + 1).setFontWeight('bold').setBackground('#e5e7eb');
  }
  return sheet;
}

function setupConfigSheet_(ss) {
  const sheet = getOrCreateSheet_(ss, SHEETS.CONFIG);
  ensureHeaders_(sheet, CONFIG_SCHEMA);
  const table = Table.open(sheet, CONFIG_SCHEMA);
  // Plain-text Value column BEFORE writing defaults: otherwise Sheets auto-converts values such
  // as "4, 7" (FOLLOW_UP_INTERVAL_DAYS) into a date. Found during the first real deployment.
  if (sheet.getMaxRows() > 1) sheet.getRange(2, table.columnOf('value'), sheet.getMaxRows() - 1, 1).setNumberFormat('@');
  const existingKeys = table.records().map(function (r) { return Util.str(r.key); });
  const missing = defaultConfigDefinitions_().filter(function (d) { return existingKeys.indexOf(d.key) === -1; });
  table.append(missing.map(function (d) { return { section: d.section, key: d.key, value: d.value, description: d.description }; }));
  table.commit();
  styleHeaderRow_(sheet, 4);
  sheet.setFrozenColumns(2);
  sheet.setColumnWidth(1, 90);
  sheet.setColumnWidth(2, 260);
  sheet.setColumnWidth(3, 380);
  sheet.setColumnWidth(4, 520);
  const rows = sheet.getLastRow();
  if (rows > 1) {
    sheet.getRange(2, 2, rows - 1, 1).setFontWeight('bold').setFontFamily('Roboto Mono');
    sheet.getRange(2, 3, rows - 1, 1).setBackground('#fffbeb').setWrap(true);
    sheet.getRange(2, 4, rows - 1, 1).setFontColor('#6b7280').setWrap(true);
    sheet.getRange(2, 1, rows - 1, 4).setVerticalAlignment('top');
  }
  return missing.length;
}

function setupTemplatesSheet_(ss) {
  const sheet = getOrCreateSheet_(ss, SHEETS.TEMPLATES);
  ensureHeaders_(sheet, TEMPLATE_SCHEMA);
  const table = Table.open(sheet, TEMPLATE_SCHEMA);
  let seeded = 0;
  if (!table.records().some(function (r) { return Util.str(r.templateId); })) {
    table.append(defaultTemplates_());
    table.commit();
    seeded = defaultTemplates_().length;
  }
  styleHeaderRow_(sheet, TEMPLATE_SCHEMA.length);
  [120, 110, 170, 70, 300, 560, 260].forEach(function (w, i) { sheet.setColumnWidth(i + 1, w); });
  const rows = sheet.getLastRow();
  if (rows > 1) {
    sheet.getRange(2, 1, rows - 1, TEMPLATE_SCHEMA.length).setWrap(true).setVerticalAlignment('top');
    // NOT insertCheckboxes(): Google documents that it sets every cell to false, which would
    // deactivate all templates. Checkbox data validation renders the same UI and keeps values.
    sheet.getRange(2, table.columnOf('active'), rows - 1, 1)
      .setDataValidation(SpreadsheetApp.newDataValidation().requireCheckbox().build());
  }
  sheet.getRange(1, table.columnOf('body')).setNote('Placeholders: {{first_name}} {{company_name}} {{industry}} {{city}} {{location_phrase}} {{service}} {{service_lower}} ' +
    '{{personalization_line}} {{sender_name}} {{sender_title}} {{org_name}} {{org_description}} {{cta}} {{signature}} {{original_subject}}. ' +
    'Fallback syntax: {{industry|early-stage}}. Stage: initial, follow_up_1, follow_up_2 ...');
  return seeded;
}

function setupSimpleTable_(ss, name, schema, widths, color) {
  const sheet = getOrCreateSheet_(ss, name);
  ensureHeaders_(sheet, schema);
  styleHeaderRow_(sheet, schema.length, color);
  (widths || []).forEach(function (w, i) { sheet.setColumnWidth(i + 1, w); });
  const rows = sheet.getMaxRows();
  if (rows > 1) sheet.getRange(2, 1, rows - 1, schema.length).setWrapStrategy(SpreadsheetApp.WrapStrategy.CLIP).setVerticalAlignment('top');
  return sheet;
}

function startHereContent_() {
  return [
    [APP.NAME + ' - AI-assisted startup prospecting & outreach (v' + APP.VERSION + ')', 'title'],
    ['Import prospects, qualify them with transparent rules, enrich them with Claude or ChatGPT (copy/paste, no API costs), generate personalized emails and create Gmail drafts for review. Emails are never sent automatically.', 'text'],
    ['', ''],
    ['Try it in 1 minute (safe demo)', 'h'],
    ['ProspectFlow > Setup > Run Full Demo (dry run). Loads ~28 fictional prospects, runs every step and shows which drafts WOULD be created. Nothing is emailed or drafted.', 'text'],
    ['', ''],
    ['Your workflow', 'h'],
    ['1. Paste your Apollo export (with its header row) into "Raw Imports" starting at cell E1, then ProspectFlow > 1. Import & Validate Prospects.', 'text'],
    ['2. ProspectFlow > 2. Run Lead Qualification. Adjust your ideal customer profile and scoring on the "Config" sheet.', 'text'],
    ['3. Review "Needs Review" rows on the Pipeline. Fix data, then Pipeline > Re-qualify Selected Rows, or set the Status manually.', 'text'],
    ['4. ProspectFlow > 3. Generate AI Batch Prompt. Review it, then copy it into Claude or ChatGPT. (Contact name/email fields are excluded and contact details are redacted from descriptions.)', 'text'],
    ['5. ProspectFlow > 4. Import AI Results. Paste the JSON reply. Invalid or unmatched results are rejected; risky claims are flagged.', 'text'],
    ['6. ProspectFlow > 5. Generate Outreach. Uses the AI draft when it is reliable, otherwise your template. Skip steps 4-5 to work fully without AI.', 'text'],
    ['7. Review emails (6. Preview Outreach), edit if needed, then select rows and 7. Approve Selected Prospects.', 'text'],
    ['8. ProspectFlow > 8. Create Gmail Drafts. Dry run by default. Set DRY_RUN = FALSE on Config to create real drafts (you will be asked to confirm).', 'text'],
    ['9. After you send an email from Gmail, select the row and use Pipeline > Mark Selected as Sent. Record replies and conversions the same way.', 'text'],
    ['10. Pipeline > Refresh Follow-Ups marks prospects whose follow-up date has arrived; step 8 then drafts the follow-up.', 'text'],
    ['', ''],
    ['Safety rules built in', 'h'],
    ['- No code path sends email. Drafts are created only for prospects approved through the menu, for the exact copy that was approved.', 'text'],
    ['- Dry run by default (no Gmail calls; it still writes previews to Logs). Live drafts need DRY_RUN = FALSE and confirmation of the exact plan. Synthetic demo rows are blocked.', 'text'],
    ['- If a Gmail call has an unknown outcome, the row is held (Gmail Draft ID = UNCERTAIN:...) instead of retried. Check Gmail Drafts, then set Draft Created or clear the ID.', 'text'],
    ['- Uses the gmail.compose permission (manage drafts and send; no inbox reading). No external APIs, no paid services.', 'text'],
    ['- Status changes follow explicit rules; invalid dropdown changes are reverted. Every action is logged in "Logs" and "Run History".', 'text'],
    ['', ''],
    ['Tabs', 'h'],
    ['Dashboard - KPIs and charts.  Pipeline - one row per prospect (the CRM).  Raw Imports - pasted exports, kept unchanged.  AI Enrichment - batch history and stored prompts.', 'text'],
    ['Templates - email templates.  Config - ideal customer profile, scoring, sender identity, safety switches.  Logs / Run History - audit trail and measured run statistics.', 'text'],
    ['', ''],
    ['Troubleshooting: see docs/TROUBLESHOOTING.md in the GitHub repository. ProspectFlow > Run Validation Tests checks the core logic without touching your data.', 'text'],
  ];
}

function setupStartSheet_(ss) {
  const sheet = getOrCreateSheet_(ss, SHEETS.START);
  const content = startHereContent_();
  ensureSheetSize_(sheet, content.length + 2, 3);
  sheet.getRange(1, 1, Math.max(sheet.getMaxRows(), 1), 3).breakApart().clearContent().clearFormat();
  sheet.setHiddenGridlines(true);
  sheet.setColumnWidth(1, 24);
  sheet.setColumnWidth(2, 900);
  sheet.getRange(2, 2, content.length, 1).setValues(content.map(function (c) { return [c[0]]; })).setWrap(true).setVerticalAlignment('top');
  content.forEach(function (c, i) {
    const cell = sheet.getRange(i + 2, 2);
    if (c[1] === 'title') cell.setFontSize(18).setFontWeight('bold').setFontColor('#1f2937');
    if (c[1] === 'h') cell.setFontSize(12).setFontWeight('bold').setFontColor('#1d4ed8');
  });
  return sheet;
}

/**
 * Builds or repairs the workspace. Safe to run any number of times.
 * @return {Object} run summary
 */
function initializeWorkspace_(ss) {
  return withDocumentLock_(function () {
    // Logs/Run History first so this run itself can be logged.
    setupSimpleTable_(ss, SHEETS.LOGS, LOG_SCHEMA, [150, 170, 70, 100, 110, 90, 520, 300], '#374151');
    setupSimpleTable_(ss, SHEETS.RUNS, RUN_SCHEMA, [170, 150, 160, 80, 100, 120, 90, 80, 70, 170, 420], '#374151');
    const run = Runs.start('initialize');
    setupStartSheet_(ss);
    getOrCreateSheet_(ss, SHEETS.DASHBOARD);
    setupPipelineSheet_(ss);
    setupRawSheet_(ss);
    setupSimpleTable_(ss, SHEETS.AI, AI_BATCH_SCHEMA, [170, 140, 140, 260, 80, 80, 80, 80, 140, 360, 360], '#4c1d95');
    const seeded = setupTemplatesSheet_(ss);
    const addedSettings = setupConfigSheet_(ss);

    sheetOrder_().forEach(function (name, i) {
      const s = ss.getSheetByName(name);
      if (!s) return;
      ss.setActiveSheet(s);
      ss.moveActiveSheet(i + 1);
    });
    const stray = ss.getSheetByName('Sheet1');
    if (stray && stray.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(stray);

    refreshDashboard_(ss);
    ss.setActiveSheet(ss.getSheetByName(SHEETS.START));
    run.count('succeeded');
    run.info('Workspace', 'Workspace ready. ' + addedSettings + ' config setting(s) added, ' + seeded + ' template(s) seeded.');
    return run.finish(ss, 'Success', 'Workspace initialized (' + addedSettings + ' settings added, ' + seeded + ' templates seeded).');
  });
}
