/**
 * Log.gs
 * Structured, buffered logging.
 *
 * Every workflow action runs inside a Run. A Run:
 *  - has a unique ID that ties log lines and the Run History summary together,
 *  - buffers log lines and writes them in ONE sheet call when it finishes,
 *  - counts processed / succeeded / skipped / failed records (the measurable outcomes
 *    reported on the dashboard - nothing is estimated),
 *  - tracks a time budget so long jobs stop cleanly before Apps Script's 6-minute limit.
 *
 * (Named ActivityLog/Runs because Apps Script already has a global called Logger.)
 */

const LOG_LEVEL = Object.freeze({ INFO: 'INFO', WARN: 'WARN', ERROR: 'ERROR', DRY_RUN: 'DRY_RUN' });

const Runs = {
  /**
   * @param {string} action e.g. 'import', 'qualify'
   * @param {Object=} opts {mode: 'dry-run'|'live'|'', maxRuntimeMs: number}
   */
  start: function (action, opts) {
    return new Run_(action, opts || {});
  },
};

function Run_(action, opts) {
  const started = new Date();
  this.id = 'R-' + Utilities.formatDate(started, 'UTC', 'yyyyMMdd-HHmmss') + '-' +
    Math.floor(Math.random() * 46656).toString(36).toUpperCase().padStart(3, '0');
  this.action = action;
  this.mode = opts.mode || '';
  this.startedAt = started;
  this.maxRuntimeMs = typeof opts.maxRuntimeMs === 'number' && opts.maxRuntimeMs >= 0 ? opts.maxRuntimeMs : 270000;
  this.entries = [];
  this.counts = { processed: 0, succeeded: 0, skipped: 0, failed: 0 };
  this.stoppedEarly = false;
}

Run_.prototype.log = function (level, module, message, prospectId, details) {
  const entry = {
    timestamp: Clock.now(),
    runId: this.id,
    level: level,
    module: module,
    action: this.action,
    prospectId: prospectId || '',
    message: message,
    details: details === undefined ? '' : Util.truncate(Util.safeJson(details), 2000),
  };
  this.entries.push(entry);
  if (typeof console !== 'undefined' && !Run_.quiet) {
    console.log('[' + level + '] ' + module + (prospectId ? ' ' + prospectId : '') + ': ' + message);
  }
  return entry;
};
Run_.prototype.info = function (m, msg, id, d) { return this.log(LOG_LEVEL.INFO, m, msg, id, d); };
Run_.prototype.warn = function (m, msg, id, d) { return this.log(LOG_LEVEL.WARN, m, msg, id, d); };
Run_.prototype.error = function (m, msg, id, d) { return this.log(LOG_LEVEL.ERROR, m, msg, id, d); };
Run_.prototype.dryRun = function (m, msg, id, d) { return this.log(LOG_LEVEL.DRY_RUN, m, msg, id, d); };

Run_.prototype.count = function (kind, n) {
  this.counts[kind] = (this.counts[kind] || 0) + (n === undefined ? 1 : n);
};

Run_.prototype.elapsedMs = function () { return new Date().getTime() - this.startedAt.getTime(); };

/** True when the run should stop to stay inside the execution time limit. */
Run_.prototype.outOfTime = function () {
  if (this.elapsedMs() > this.maxRuntimeMs) {
    if (!this.stoppedEarly) {
      this.warn('Runtime', 'Stopped early to stay within the Apps Script time limit. Run the action again to continue - completed work will not be repeated.');
    }
    this.stoppedEarly = true;
    return true;
  }
  return false;
};

/**
 * Persists buffered log lines and a Run History row. Safe to call with ss = null (tests).
 * @return {Object} run summary
 */
Run_.prototype.finish = function (ss, outcome, summaryText, opts) {
  const skipHistory = !!(opts && opts.skipHistory);
  const durationMs = this.elapsedMs();
  const result = {
    runId: this.id,
    action: this.action,
    mode: this.mode,
    durationMs: durationMs,
    processed: this.counts.processed,
    succeeded: this.counts.succeeded,
    skipped: this.counts.skipped,
    failed: this.counts.failed,
    stoppedEarly: this.stoppedEarly,
    outcome: outcome || (this.counts.failed ? 'Completed with errors' : 'Success'),
    summary: summaryText || '',
  };
  if (ss) {
    try {
      const logSheet = ss.getSheetByName(SHEETS.LOGS);
      if (logSheet && this.entries.length) {
        const logs = Table.open(logSheet, LOG_SCHEMA);
        logs.append(this.entries);
        logs.commit();
      }
      const runSheet = ss.getSheetByName(SHEETS.RUNS);
      if (runSheet && !skipHistory) {
        const runs = Table.open(runSheet, RUN_SCHEMA);
        runs.append([{
          runId: result.runId, startedAt: this.startedAt, action: result.action, mode: result.mode,
          durationMs: durationMs, processed: result.processed, succeeded: result.succeeded,
          skipped: result.skipped, failed: result.failed,
          outcome: result.stoppedEarly ? result.outcome + ' (stopped early)' : result.outcome,
          summary: Util.truncate(result.summary, 500),
        }]);
        runs.commit();
      }
    } catch (e) {
      // Logging must never mask the real outcome of a run.
      console.error('Failed to persist logs: ' + e.message);
    }
  }
  return result;
};

/**
 * Runs fn while holding the document lock so two users (or a double-click) cannot
 * process the same rows concurrently.
 */
function withDocumentLock_(fn) {
  const lock = LockService.getDocumentLock();
  if (!lock.tryLock(10000)) {
    throw new UserError('Another ProspectFlow action is still running. Wait a few seconds and try again.');
  }
  try {
    return fn();
  } finally {
    // Google recommends flushing pending spreadsheet writes before releasing the lock, so the
    // next lock holder sees them.
    try { SpreadsheetApp.flush(); } finally { lock.releaseLock(); }
  }
}
