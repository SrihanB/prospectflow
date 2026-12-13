/**
 * Dashboard.gs
 * KPI computation (pure, unit-tested) and rendering to the Dashboard sheet with native
 * Sheets charts.
 *
 * Funnel metrics count "ever reached" using timestamps (qualifiedAt, enrichedAt, ...), not
 * current status: a prospect that is now Converted still counts as Qualified, Sent, etc.
 * Rates show "n/a" when the denominator is zero rather than a misleading 0%.
 *
 * Decision: values are computed in script and written on refresh (instead of live
 * formulas) so there is one tested source of truth and the "Data scope" filter applies
 * consistently to every number.
 */

const DASHBOARD_SCOPES = Object.freeze(['All data', 'Real only', 'Synthetic only']);

const Metrics = {
  inScope: function (r, scope) {
    if (scope === 'Real only') return Util.normalizeOrigin(r.dataOrigin) === DATA_ORIGIN.REAL;
    if (scope === 'Synthetic only') return Util.normalizeOrigin(r.dataOrigin) !== DATA_ORIGIN.REAL;
    return true;
  },

  /**
   * @param {Array} allRecords pipeline records
   * @param {string} scope one of DASHBOARD_SCOPES
   * @param {Date} now
   * @param {Object=} extras {logErrorCount, runs: Array}
   */
  compute: function (allRecords, scope, now, extras) {
    const ex = extras || {};
    const recs = allRecords.filter(function (r) { return r.prospectId && Metrics.inScope(r, scope); });
    const has = function (k) { return recs.filter(function (r) { return !Util.isBlank(r[k]); }).length; };
    const byStatus = {};
    STATUS_ORDER.forEach(function (s) { byStatus[s] = 0; });
    recs.forEach(function (r) { byStatus[r.status] = (byStatus[r.status] || 0) + 1; });

    const evaluated = has('ruleScore');
    const qualified = has('qualifiedAt');
    const aiRequested = recs.filter(function (r) { return !Util.isBlank(r.aiRequestedAt) || !Util.isBlank(r.enrichedAt); }).length;
    const enriched = has('enrichedAt');
    const sent = has('firstSentAt');
    const replied = has('repliedAt');
    const converted = has('convertedAt');
    const rate = function (n, d) { return d ? n / d : null; };

    const horizon = Util.addDays(Util.startOfDay(now), 15);
    const followUps = recs.filter(function (r) {
      if (r.status === STATUS.FOLLOW_UP_DUE) return true;
      const d = Util.toDate(r.nextFollowUpAt);
      return r.status === STATUS.SENT && d && d.getTime() < horizon.getTime();
    }).map(function (r) {
      return { prospectId: r.prospectId, company: r.companyName, contact: r.contactName,
        due: Util.toDate(r.nextFollowUpAt), emailsSent: Number(r.touchCount || 0), status: r.status };
    }).sort(function (a, b) { return (a.due ? a.due.getTime() : 0) - (b.due ? b.due.getTime() : 0); });

    const rowErrors = recs.filter(function (r) { return r.status === STATUS.ERROR || !Util.isBlank(r.lastError); }).length;

    return {
      scope: scope,
      total: recs.length,
      // Anything not clearly Real is counted (and bannered) as synthetic/unverified.
      synthetic: recs.filter(function (r) { return Util.normalizeOrigin(r.dataOrigin) !== DATA_ORIGIN.REAL; }).length,
      real: recs.filter(function (r) { return Util.normalizeOrigin(r.dataOrigin) === DATA_ORIGIN.REAL; }).length,
      byStatus: byStatus,
      evaluated: evaluated,
      qualified: qualified,
      disqualified: byStatus[STATUS.DISQUALIFIED] || 0,
      needsReview: byStatus[STATUS.NEEDS_REVIEW] || 0,
      qualificationRate: rate(qualified, evaluated),
      aiRequested: aiRequested,
      enriched: enriched,
      aiCompletionRate: rate(enriched, aiRequested),
      outreachReady: has('emailBody'),
      approved: has('approvedAt'),
      drafts: recs.filter(function (r) { return !Util.isBlank(r.draftCreatedAt) || !Util.isBlank(r.draftId); }).length,
      sent: sent,
      replied: replied,
      responseRate: rate(replied, sent),
      converted: converted,
      conversionRate: rate(converted, sent),
      followUps: followUps,
      rowErrors: rowErrors,
      logErrors: ex.logErrorCount || 0,
      funnel: [
        ['Imported', recs.length], ['Qualified', qualified], ['AI enriched', enriched], ['Outreach ready', has('emailBody')],
        ['Approved', has('approvedAt')], ['Draft created', recs.filter(function (r) { return !Util.isBlank(r.draftCreatedAt); }).length],
        ['Marked sent', sent], ['Replied', replied], ['Converted', converted],
      ],
      activity: Metrics.activity(ex.runs || []),
    };
  },

  /** Measured automation activity from Run History (never estimated). */
  activity: function (runs) {
    const by = {};
    runs.forEach(function (r) {
      const a = Util.str(r.action);
      if (!a || a.indexOf('status') === 0) return;
      const key = a + (r.mode ? ' (' + r.mode + ')' : '');
      by[key] = by[key] || { action: key, runs: 0, processed: 0, succeeded: 0, failed: 0, totalMs: 0 };
      by[key].runs++;
      by[key].processed += Number(r.processed) || 0;
      by[key].succeeded += Number(r.succeeded) || 0;
      by[key].failed += Number(r.failed) || 0;
      by[key].totalMs += Number(r.durationMs) || 0;
    });
    return Object.keys(by).map(function (k) {
      const x = by[k];
      x.avgMs = x.runs ? Math.round(x.totalMs / x.runs) : 0;
      x.msPerRecord = x.processed ? Math.round(x.totalMs / x.processed) : 0;
      return x;
    });
  },
};

// ---------------- Rendering ----------------

const DASH = Object.freeze({
  SCOPE_CELL: 'C2',
  COLORS: { ink: '#1f2937', muted: '#6b7280', card: '#f8fafc', border: '#d1d5db', accent: '#1d4ed8', warn: '#fef3c7', warnInk: '#92400e', ok: '#ecfdf5', okInk: '#065f46', head: '#e5e7eb' },
});

function refreshDashboard_(ss) {
  const sheet = ss.getSheetByName(SHEETS.DASHBOARD);
  if (!sheet) throw new UserError('Dashboard sheet not found. Run Initialize Workspace.');
  const scopeRaw = Util.str(sheet.getRange(DASH.SCOPE_CELL).getValue());
  const scope = DASHBOARD_SCOPES.indexOf(scopeRaw) === -1 ? 'All data' : scopeRaw;
  const pipeline = Table.open(ss.getSheetByName(SHEETS.PIPELINE), PIPELINE_SCHEMA).records();
  const runs = ss.getSheetByName(SHEETS.RUNS) ? Table.open(ss.getSheetByName(SHEETS.RUNS), RUN_SCHEMA).records() : [];
  const logs = ss.getSheetByName(SHEETS.LOGS) ? Table.open(ss.getSheetByName(SHEETS.LOGS), LOG_SCHEMA).records() : [];
  const logErrorCount = logs.filter(function (l) { return l.level === LOG_LEVEL.ERROR; }).length;
  const now = Clock.now();
  const m = Metrics.compute(pipeline, scope, now, { logErrorCount: logErrorCount, runs: runs });
  renderDashboard_(sheet, m, now);
  return m;
}

function renderDashboard_(sheet, m, now) {
  const C = DASH.COLORS;
  const tz = Session.getScriptTimeZone();
  ensureSheetSize_(sheet, 80, 14);
  sheet.getCharts().forEach(function (ch) { sheet.removeChart(ch); });
  sheet.getRange(1, 1, 80, 14).breakApart().clearContent().clearFormat().clearDataValidations();
  sheet.setHiddenGridlines(true);
  sheet.setColumnWidth(1, 16);
  sheet.setColumnWidths(2, 12, 96);
  sheet.setColumnWidth(14, 16);

  sheet.getRange('B1').setValue(APP.NAME + ' - Outreach Dashboard').setFontSize(18).setFontWeight('bold').setFontColor(C.ink);
  sheet.getRange('B2').setValue('Data scope:').setFontColor(C.muted).setHorizontalAlignment('right');
  sheet.getRange(DASH.SCOPE_CELL).setValue(m.scope).setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInList(DASHBOARD_SCOPES.slice(), true).setAllowInvalid(false).build())
    .setFontWeight('bold').setBackground('#eef2ff');
  sheet.getRange('E2').setValue('Change the scope, then ProspectFlow > Refresh Dashboard.').setFontColor(C.muted).setFontStyle('italic');
  sheet.getRange('J2').setValue('Last refreshed: ' + Utilities.formatDate(now, tz, 'yyyy-MM-dd HH:mm')).setFontColor(C.muted);

  const banner = sheet.getRange('B3:M3').merge().setWrap(true).setFontWeight('bold').setVerticalAlignment('middle');
  sheet.setRowHeight(3, 30);
  if (m.synthetic > 0) {
    banner.setValue('SYNTHETIC DEMONSTRATION DATA: ' + m.synthetic + ' of ' + m.total + ' prospects shown are fictional. These figures are not real outreach results.')
      .setBackground(C.warn).setFontColor(C.warnInk);
  } else {
    banner.setValue(m.total ? 'Showing real data only (' + m.total + ' prospects). Sent, reply and conversion figures are only what users recorded.' : 'No prospects yet. Import prospects or run the demo.')
      .setBackground(C.ok).setFontColor(C.okInk);
  }

  const pct = function (v) { return v === null ? 'n/a' : v; };
  const cards = [
    ['Prospects imported', m.total, m.real + ' real / ' + m.synthetic + ' synthetic'],
    ['Qualified', m.qualified, m.needsReview + ' awaiting review'],
    ['Disqualified', m.disqualified, 'excluded or below threshold'],
    ['Qualification rate', pct(m.qualificationRate), m.qualified + ' of ' + m.evaluated + ' evaluated'],
    ['AI enrichment completion', pct(m.aiCompletionRate), m.enriched + ' of ' + m.aiRequested + ' requested'],
    ['Drafts created', m.drafts, 'in Gmail (never auto-sent)'],
    ['Emails marked sent', m.sent, 'recorded by the user'],
    ['Replies recorded', m.replied, 'recorded by the user'],
    ['Response rate', pct(m.responseRate), m.replied + ' of ' + m.sent + ' sent'],
    ['Conversions recorded', m.converted, 'recorded by the user'],
    ['Conversion rate', pct(m.conversionRate), m.converted + ' of ' + m.sent + ' sent'],
    ['Processing errors', m.logErrors + m.rowErrors, m.logErrors + ' logged, ' + m.rowErrors + ' on rows (rejected inputs are warnings)'],
  ];
  cards.forEach(function (card, i) {
    const row = 5 + Math.floor(i / 4) * 4;
    const col = 2 + (i % 4) * 3;
    sheet.getRange(row, col, 1, 3).merge().setValue(card[0]).setFontColor(C.muted).setFontSize(9).setBackground(C.card);
    const v = sheet.getRange(row + 1, col, 1, 3).merge().setValue(card[1]).setFontSize(20).setFontWeight('bold')
      .setFontColor(C.accent).setBackground(C.card).setHorizontalAlignment('left');
    if (typeof card[1] === 'number' && /rate|completion/.test(card[0])) v.setNumberFormat('0.0%');
    sheet.getRange(row + 2, col, 1, 3).merge().setValue(card[2]).setFontColor(C.muted).setFontSize(8).setBackground(C.card);
    sheet.getRange(row, col, 3, 3).setBorder(true, true, true, true, false, false, C.border, SpreadsheetApp.BorderStyle.SOLID);
  });

  // Pipeline distribution
  const sectionHeader = function (a1, text) {
    sheet.getRange(a1).setValue(text).setFontWeight('bold').setFontSize(11).setFontColor(C.ink);
  };
  sectionHeader('B18', 'Pipeline distribution');
  const dist = [['Status', 'Prospects']].concat(STATUS_ORDER.map(function (s) { return [s, m.byStatus[s] || 0]; }));
  sheet.getRange(19, 2, dist.length, 2).setValues(dist);
  sheet.getRange(19, 2, 1, 2).setFontWeight('bold').setBackground(C.head);

  sectionHeader('E18', 'Outreach funnel (ever reached)');
  const funnel = [['Stage', 'Prospects']].concat(m.funnel);
  sheet.getRange(19, 5, funnel.length, 2).setValues(funnel);
  sheet.getRange(19, 5, 1, 2).setFontWeight('bold').setBackground(C.head);

  sectionHeader('H18', 'Upcoming follow-ups (overdue + next 14 days)');
  const fu = [['Prospect', 'Company', 'Due', 'Emails sent', 'Status']];
  m.followUps.slice(0, 12).forEach(function (f) {
    fu.push([f.prospectId, f.company, f.due ? Utilities.formatDate(f.due, tz, 'yyyy-MM-dd') : 'now', f.emailsSent, f.status]);
  });
  if (fu.length === 1) fu.push(['None', '', '', '', '']);
  sheet.getRange(19, 8, fu.length, 5).setValues(fu);
  sheet.getRange(19, 8, 1, 5).setFontWeight('bold').setBackground(C.head);

  sectionHeader('B35', 'Automation activity (measured from Run History, all data)');
  const act = [['Action', 'Runs', 'Records', 'Succeeded', 'Failed', 'Avg run (ms)', 'ms / record']];
  m.activity.forEach(function (a) { act.push([a.action, a.runs, a.processed, a.succeeded, a.failed, a.avgMs, a.msPerRecord]); });
  if (act.length === 1) act.push(['No runs yet', '', '', '', '', '', '']);
  sheet.getRange(36, 2, act.length, 7).setValues(act);
  sheet.getRange(36, 2, 1, 7).setFontWeight('bold').setBackground(C.head);

  // Native charts.
  const distChart = sheet.newChart().setChartType(Charts.ChartType.BAR)
    .addRange(sheet.getRange(20, 2, dist.length - 1, 2))
    .setPosition(36 + act.length + 2, 2, 0, 0)
    .setOption('title', 'Pipeline distribution').setOption('legend', { position: 'none' })
    .setOption('colors', ['#1d4ed8']).setOption('width', 520).setOption('height', 340).build();
  sheet.insertChart(distChart);
  const funnelChart = sheet.newChart().setChartType(Charts.ChartType.COLUMN)
    .addRange(sheet.getRange(20, 5, funnel.length - 1, 2))
    .setPosition(36 + act.length + 2, 8, 0, 0)
    .setOption('title', 'Outreach funnel').setOption('legend', { position: 'none' })
    .setOption('colors', ['#0f766e']).setOption('width', 520).setOption('height', 340).build();
  sheet.insertChart(funnelChart);
}
