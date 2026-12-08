/**
 * Pipeline.gs
 * CRM-style pipeline operations: manual status updates on selected rows, follow-up
 * scheduling and the onEdit guard that validates Status dropdown changes.
 *
 * ProspectFlow never infers that an email was sent or replied to (it has no inbox read
 * access by design). Sent / Replied / Converted are recorded only when the user says so.
 */

/** Pipeline row numbers covered by the user's current selection (header excluded). */
function selectedPipelineRows_(ss) {
  const sheet = ss.getActiveSheet();
  if (!sheet || sheet.getName() !== SHEETS.PIPELINE) {
    throw new UserError('Select one or more rows on the "' + SHEETS.PIPELINE + '" sheet first.');
  }
  const range = ss.getActiveRange();
  if (!range) throw new UserError('Select one or more rows on the Pipeline sheet first.');
  const rows = [];
  for (let r = Math.max(2, range.getRow()); r <= range.getLastRow(); r++) rows.push(r);
  if (!rows.length) throw new UserError('Select data rows (not the header row).');
  return rows;
}

/**
 * Applies a status change to specific rows, validated by the state machine.
 * @return {{changed: number, rejected: Array<{prospectId, reason}>, summary}}
 */
function transitionRows_(ss, rows, target, actor) {
  return withDocumentLock_(function () {
    const cfg = ConfigService.load(ss);
    const intervals = ConfigService.followUpIntervals(cfg);
    const run = Runs.start('status:' + target);
    const now = Clock.now();
    const pipeline = Table.open(ss.getSheetByName(SHEETS.PIPELINE), PIPELINE_SCHEMA);
    const targets = pipeline.records().filter(function (r) { return rows.indexOf(r._row) !== -1 && r.prospectId; });
    const rejected = [];
    let changed = 0;
    targets.forEach(function (r) {
      run.count('processed');
      const from = r.status;
      const res = StatusMachine.apply(r, target, actor || 'manual', { now: now, followUpIntervals: intervals });
      if (!res.ok) {
        rejected.push({ prospectId: r.prospectId, reason: res.reason });
        run.count('failed');
        run.warn('Pipeline', res.reason, r.prospectId);
        return;
      }
      if (res.noop) { run.count('skipped'); return; }
      pipeline.markDirty(r);
      changed++;
      run.count('succeeded');
      run.info('Pipeline', from + ' -> ' + target + (target === STATUS.SENT && r.nextFollowUpAt ? ' (follow-up due ' +
        Utilities.formatDate(r.nextFollowUpAt, Session.getScriptTimeZone(), 'yyyy-MM-dd') + ')' : ''), r.prospectId);
    });
    pipeline.commit();
    const text = changed + ' moved to ' + target + (rejected.length ? ', ' + rejected.length + ' not allowed' : '') + '.';
    return { changed: changed, rejected: rejected, summary: run.finish(ss, rejected.length ? 'Completed with rejections' : 'Success', text) };
  });
}

/** Sent prospects whose follow-up date has arrived become Follow-Up Due. Idempotent. */
function refreshFollowUps_(ss) {
  return withDocumentLock_(function () {
    const run = Runs.start('follow-ups');
    const now = Clock.now();
    const pipeline = Table.open(ss.getSheetByName(SHEETS.PIPELINE), PIPELINE_SCHEMA);
    pipeline.records().forEach(function (r) {
      if (r.status !== STATUS.SENT) return;
      const due = Util.toDate(r.nextFollowUpAt);
      if (!due) return;
      run.count('processed');
      if (due.getTime() > now.getTime()) { run.count('skipped'); return; }
      const res = StatusMachine.apply(r, STATUS.FOLLOW_UP_DUE, 'system', { now: now });
      if (res.ok) {
        pipeline.markDirty(r);
        run.count('succeeded');
        run.info('Pipeline', 'Follow-up ' + Number(r.touchCount || 0) + ' is due.', r.prospectId);
      } else {
        run.count('failed');
        run.warn('Pipeline', res.reason, r.prospectId);
      }
    });
    pipeline.commit();
    return run.finish(ss, null, run.counts.succeeded + ' follow-up(s) now due.');
  });
}

/**
 * onEdit guard for the Status column (called from the simple onEdit trigger).
 * Reverts illegal transitions and applies side effects (timestamps, follow-up dates)
 * for legal ones, so the dropdown is as safe as the menu actions.
 */
function handlePipelineEdit_(e) {
  if (!e || !e.range) return;
  const sheet = e.range.getSheet();
  if (sheet.getName() !== SHEETS.PIPELINE) return;
  const ss = sheet.getParent();
  let table;
  try { table = Table.open(sheet, PIPELINE_SCHEMA); } catch (err) { return; }
  const statusCol = table.columnOf('status');
  const r0 = e.range.getRow(), c0 = e.range.getColumn();
  const touchesStatus = c0 <= statusCol && statusCol <= c0 + e.range.getNumColumns() - 1 && e.range.getLastRow() >= 2;
  if (!touchesStatus) return;
  if (e.range.getNumRows() > 1 || e.range.getNumColumns() > 1) {
    // Pasted statuses cannot be validated here (Apps Script gives no old values for multi-cell
    // edits). Safety does not depend on this guard: drafts require a matching approval record.
    ss.toast('Statuses pasted in bulk are not validated and do not count as approval - no draft will be created for them. ' +
      'Use the ProspectFlow > Pipeline menu or 7. Approve Selected Prospects.', APP.NAME, 10);
    return;
  }
  if (r0 < 2) return;
  const oldValue = e.oldValue === undefined ? '' : String(e.oldValue);
  const newValue = e.value === undefined ? '' : String(e.value);
  const values = sheet.getRange(r0, 1, 1, table.width).getValues()[0];
  const rec = table._toRecord(values, r0);
  if (!rec.prospectId) return; // not a ProspectFlow row
  if (!newValue) {
    e.range.setValue(oldValue);
    ss.toast('Status cannot be blank. Reverted to "' + oldValue + '".', APP.NAME, 6);
    return;
  }
  if (!oldValue) return; // first value on a manually added row
  rec.status = oldValue;
  let intervals = [];
  try { intervals = ConfigService.followUpIntervals(ConfigService.load(ss)) || []; } catch (err) { intervals = []; }
  const now = Clock.now();
  const res = StatusMachine.apply(rec, newValue, 'manual', { now: now, followUpIntervals: intervals });
  const run = Runs.start('status-edit');
  if (!res.ok) {
    e.range.setValue(oldValue);
    ss.toast(res.reason + ' Reverted to "' + oldValue + '".', APP.NAME, 10);
    run.warn('Pipeline', 'Dropdown change ' + oldValue + ' -> ' + newValue + ' rejected: ' + res.reason, rec.prospectId);
  } else if (!res.noop) {
    table.markDirty(rec);
    table.commit();
    run.info('Pipeline', 'Dropdown change ' + oldValue + ' -> ' + newValue, rec.prospectId);
  }
  run.finish(ss, null, '', { skipHistory: true });
}
