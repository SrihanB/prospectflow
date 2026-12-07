/**
 * GmailDrafts.gs
 * Plans and creates Gmail DRAFTS. ProspectFlow has no code path that sends email.
 *
 * Safety layers (all must pass before a live draft is created):
 *   1. Config DRY_RUN must be FALSE (default TRUE).
 *   2. The menu action asks for explicit confirmation with the exact draft count.
 *   3. Only prospects in status Approved (or Follow-Up Due for follow-ups) are eligible.
 *   4. A draft is created at most once per prospect per sequence stage (draftStage + draftId).
 *   5. Recipients are re-validated; excluded domains are refused.
 *   6. Synthetic records are refused in live mode unless explicitly allowed.
 *   7. DRAFT_BATCH_LIMIT caps drafts per run.
 * Each draft's ID is written to the sheet immediately after creation, so a timeout
 * mid-run can never cause a duplicate draft on the next run.
 *
 * Gateway interface (replaceable):  createDraft({to, toName, subject, body}) -> {draftId, messageId}
 *   AdvancedGmailGateway_ uses the Gmail advanced service with the narrow gmail.compose scope
 *   (GmailApp would require full mailbox access: https://mail.google.com/).
 */

const DraftPlanner = {
  /** Which draft (if any) a record needs right now. */
  requiredStage: function (r) {
    if (r.status === STATUS.APPROVED && !(Number(r.touchCount || 0) > 0)) return DRAFT_STAGE.INITIAL;
    if (r.status === STATUS.FOLLOW_UP_DUE) return StatusMachine.nextDraftStage(r);
    return '';
  },

  /**
   * @param {Array} records
   * @param {Object} cfg
   * @param {Array} templates
   * @param {{live: boolean}} opts
   * @return {Array<{record, stage, to, subject, body, action: 'create'|'skip', reason}>}
   */
  plan: function (records, cfg, templates, opts) {
    const live = !!(opts && opts.live);
    const items = [];
    let creating = 0;
    records.forEach(function (r) {
      const stage = DraftPlanner.requiredStage(r);
      if (!stage) return;
      const item = { record: r, stage: stage, to: Util.str(r.contactEmail), subject: '', body: '', action: 'skip', reason: '' };
      items.push(item);
      if (Util.str(r.draftStage) === stage && !Util.isBlank(r.draftId)) {
        item.reason = 'A draft for this stage already exists (' + r.draftId + ').';
        return;
      }
      if (!Util.isValidEmail(item.to)) { item.reason = 'Invalid recipient address.'; return; }
      if (Util.domainInList(Util.emailDomain(item.to), cfg.EXCLUDED_EMAIL_DOMAINS)) { item.reason = 'Recipient domain is on the excluded list.'; return; }
      if (stage === DRAFT_STAGE.INITIAL) {
        item.subject = Util.str(r.emailSubject);
        item.body = Util.str(r.emailBody);
        if (!item.subject || !item.body) { item.reason = 'No outreach copy. Run Generate Outreach.'; return; }
        if (Issues.hasAny(r.outreachIssues, BLOCKING_OUTREACH_ISSUES)) { item.reason = 'Outreach has blocking issues: ' + Issues.codes(r.outreachIssues).join(', '); return; }
        if (/\{\{/.test(item.subject + item.body)) { item.reason = 'Outreach still contains {{placeholders}}.'; return; }
      } else {
        const c = Outreach.composeFollowUp(r, cfg, templates, stage);
        if (Issues.hasAny(Issues.format(c.issues), BLOCKING_OUTREACH_ISSUES)) {
          item.reason = 'Follow-up template problem: ' + Issues.format(c.issues.filter(function (i) { return BLOCKING_OUTREACH_ISSUES.indexOf(i.code) !== -1; }));
          return;
        }
        item.subject = c.subject;
        item.body = c.body;
      }
      if (live && r.dataOrigin === DATA_ORIGIN.SYNTHETIC && !cfg.ALLOW_LIVE_DRAFTS_FOR_SYNTHETIC) {
        item.reason = 'Synthetic record: live drafts are disabled (ALLOW_LIVE_DRAFTS_FOR_SYNTHETIC = FALSE).';
        return;
      }
      if (creating >= cfg.DRAFT_BATCH_LIMIT) { item.reason = 'DRAFT_BATCH_LIMIT reached - run again to continue.'; return; }
      creating++;
      item.action = 'create';
    });
    return items;
  },
};

const Mime = {
  /** Removes CR/LF so header values cannot inject extra headers. */
  headerSafe_: function (s) { return Util.str(s).replace(/[\r\n]+/g, ' '); },

  /** RFC 2047 encoded-word for non-ASCII header text. */
  encodeHeader_: function (s) {
    const v = Mime.headerSafe_(s);
    return /^[\x20-\x7e]*$/.test(v) ? v : '=?UTF-8?B?' + Utilities.base64Encode(v, Utilities.Charset.UTF_8) + '?=';
  },

  wrap76_: function (s) { return (s.match(/.{1,76}/g) || []).join('\r\n'); },

  /** Builds a plain-text RFC 2822 message. */
  build: function (msg) {
    const to = Mime.headerSafe_(msg.to);
    const name = Mime.headerSafe_(msg.toName).replace(/["<>]/g, '');
    const toHeader = name ? Mime.encodeHeader_(name) + ' <' + to + '>' : to;
    const body = Util.str(msg.body).replace(/\r?\n/g, '\r\n');
    return [
      'To: ' + toHeader,
      'Subject: ' + Mime.encodeHeader_(msg.subject),
      'MIME-Version: 1.0',
      'Content-Type: text/plain; charset=UTF-8',
      'Content-Transfer-Encoding: base64',
      '',
      Mime.wrap76_(Utilities.base64Encode(body, Utilities.Charset.UTF_8)),
    ].join('\r\n');
  },
};

function AdvancedGmailGateway_() { this.name = 'gmail_advanced_service'; }
AdvancedGmailGateway_.prototype.createDraft = function (msg) {
  if (typeof Gmail === 'undefined' || !Gmail.Users || !Gmail.Users.Drafts) {
    throw new UserError('The Gmail advanced service is not enabled. In the Apps Script editor: Services (+) > Gmail API > Add. See docs/SETUP.md.');
  }
  const raw = Utilities.base64EncodeWebSafe(Mime.build(msg), Utilities.Charset.UTF_8);
  const draft = Gmail.Users.Drafts.create({ message: { raw: raw } }, 'me');
  return { draftId: draft.id, messageId: draft.message ? draft.message.id : '' };
}

/**
 * Orchestrator.
 * @param {{live: boolean, confirmed: boolean, gateway?: Object}} opts
 * @return {{mode, created, skipped, failed, wouldCreate, items: Array, summary}}
 */
function createDrafts_(ss, opts) {
  const options = opts || {};
  return withDocumentLock_(function () {
    const cfg = ConfigService.load(ss);
    const live = !!options.live;
    if (live && cfg.DRY_RUN) throw new UserError('DRY_RUN is TRUE on the Config sheet, so live drafts are disabled. Set it to FALSE to create real Gmail drafts.');
    if (live && options.confirmed !== true) throw new UserError('Live draft creation requires explicit confirmation.');
    const templates = TemplateRepo.load(ss);
    const run = Runs.start('drafts', { mode: live ? 'live' : 'dry-run', maxRuntimeMs: cfg.MAX_RUNTIME_SECONDS * 1000 });
    const now = Clock.now();
    const pipeline = Table.open(ss.getSheetByName(SHEETS.PIPELINE), PIPELINE_SCHEMA);
    const plan = DraftPlanner.plan(pipeline.records(), cfg, templates, { live: live });
    const gateway = options.gateway || new AdvancedGmailGateway_();
    const out = [];
    let created = 0, wouldCreate = 0;

    for (let i = 0; i < plan.length; i++) {
      const item = plan[i];
      const r = item.record;
      const row = { prospectId: r.prospectId, company: r.companyName, to: item.to, stage: item.stage,
        subject: item.subject, body: item.body, action: item.action, reason: item.reason, dataOrigin: r.dataOrigin };
      out.push(row);
      run.count('processed');
      if (item.action !== 'create') {
        run.count('skipped');
        run.info('Drafts', 'Skipped (' + item.stage + '): ' + item.reason, r.prospectId);
        continue;
      }
      if (!live) {
        wouldCreate++;
        run.count('succeeded');
        row.action = 'would create';
        run.dryRun('Drafts', 'DRY RUN - would create ' + item.stage + ' draft to ' + item.to + ': "' + item.subject + '"', r.prospectId,
          { to: item.to, subject: item.subject, body: Util.truncate(item.body, 1500) });
        continue;
      }
      if (run.outOfTime()) { row.action = 'skip'; row.reason = 'Time limit reached - run again.'; run.count('skipped'); continue; }
      try {
        const res = gateway.createDraft({ to: item.to, toName: r.contactName, subject: item.subject, body: item.body });
        r.draftId = res.draftId;
        r.draftMessageId = res.messageId || '';
        r.draftStage = item.stage;
        r.lastError = '';
        const t = StatusMachine.apply(r, STATUS.DRAFT_CREATED, 'system', { now: now });
        if (!t.ok) run.warn('Drafts', 'Draft created but status not updated: ' + t.reason, r.prospectId);
        pipeline.markDirty(r);
        pipeline.commit(); // persist immediately: the draft exists now, whatever happens next
        created++;
        run.count('succeeded');
        row.action = 'created';
        row.draftId = res.draftId;
        run.info('Drafts', 'Created ' + item.stage + ' draft ' + res.draftId + ' to ' + item.to, r.prospectId);
      } catch (e) {
        r.lastError = 'Draft (' + item.stage + '): ' + e.message;
        r.updatedAt = now;
        pipeline.markDirty(r);
        pipeline.commit();
        run.count('failed');
        row.action = 'failed';
        row.reason = e.message;
        run.error('Drafts', 'Draft creation failed: ' + e.message, r.prospectId);
        if (e instanceof UserError) break; // configuration problem: stop, it will fail for every row
      }
    }
    const text = live
      ? created + ' draft(s) created, ' + run.counts.skipped + ' skipped, ' + run.counts.failed + ' failed.'
      : 'DRY RUN: ' + wouldCreate + ' draft(s) would be created, ' + run.counts.skipped + ' skipped. Nothing was created.';
    const summary = run.finish(ss, null, text);
    return { mode: live ? 'live' : 'dry-run', created: created, wouldCreate: wouldCreate, skipped: run.counts.skipped,
      failed: run.counts.failed, items: out, summary: summary };
  });
}
