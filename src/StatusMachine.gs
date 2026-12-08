/**
 * StatusMachine.gs
 * Explicit finite-state machine for the prospect pipeline.
 *
 * Every status change - from code, a menu action or the Status dropdown (via the onEdit
 * guard) - goes through StatusMachine.apply(), which:
 *   1. checks the transition is allowed from the current status,
 *   2. checks who may make it ('system' = only automation, 'any' = user or automation),
 *   3. checks preconditions (e.g. can't approve without a valid email and outreach copy),
 *   4. applies side effects (timestamps, send counters, follow-up dates).
 *
 * Keeping this in one table makes the rules reviewable at a glance and impossible to
 * bypass accidentally.
 */

const TRANSITIONS = Object.freeze({
  'Imported': { 'Qualified': 'system', 'Needs Review': 'any', 'Disqualified': 'any', 'Error': 'system' },
  'Needs Review': { 'Qualified': 'any', 'Disqualified': 'any', 'Error': 'system' },
  'Qualified': { 'Awaiting AI Enrichment': 'system', 'Approved': 'any', 'Disqualified': 'any', 'Needs Review': 'any' },
  'Disqualified': { 'Needs Review': 'any' },
  'Awaiting AI Enrichment': { 'Enriched': 'system', 'Qualified': 'any', 'Error': 'system' },
  'Enriched': { 'Approved': 'any', 'Disqualified': 'any', 'Needs Review': 'any', 'Awaiting AI Enrichment': 'system' },
  'Approved': { 'Draft Created': 'system', 'Qualified': 'any', 'Enriched': 'any', 'Disqualified': 'any', 'Closed': 'any', 'Error': 'system' },
  'Draft Created': { 'Sent': 'any', 'Approved': 'any', 'Follow-Up Due': 'any', 'Closed': 'any', 'Error': 'system' },
  'Sent': { 'Follow-Up Due': 'system', 'Replied': 'any', 'Converted': 'any', 'Closed': 'any' },
  'Follow-Up Due': { 'Draft Created': 'system', 'Sent': 'any', 'Replied': 'any', 'Converted': 'any', 'Closed': 'any' },
  'Replied': { 'Converted': 'any', 'Closed': 'any' },
  'Converted': { 'Closed': 'any' },
  'Closed': {},
  'Error': { 'Imported': 'any', 'Needs Review': 'any' },
});

/**
 * Approval record. Approving stores a fingerprint of (prospect, recipient, subject, body).
 * Draft creation requires the fingerprint to match the CURRENT values, so a status that was
 * pasted or typed in bulk, or copy/recipient edited after approval, never produces a draft.
 * This is the authoritative check; the onEdit guard is only a convenience.
 */
const Approval = {
  fingerprint: function (r) {
    return Util.sha256Hex(['v1', Util.str(r.prospectId), Util.str(r.contactEmail).toLowerCase(),
      Util.str(r.emailSubject), Util.str(r.emailBody).replace(/\r\n/g, '\n')].join('\u241E'));
  },
  isValid: function (r) {
    return !Util.isBlank(r.approvalFingerprint) && Util.str(r.approvalFingerprint) === Approval.fingerprint(r);
  },
  /** Human-readable reason why a record's approval is not valid ('' when valid). */
  problem: function (r) {
    if (Util.isBlank(r.approvalFingerprint)) {
      return 'No approval record: the status was not set by "7. Approve Selected Prospects" (e.g. it was pasted). Move it to Qualified/Enriched and approve it.';
    }
    if (!Approval.isValid(r)) return 'Recipient, subject or body changed after approval. Review it and approve again (7. Approve Selected Prospects).';
    return '';
  },
};

/** True once a reply, conversion or closure has been recorded: no further outreach. */
function lifecycleEnded_(r) {
  return !Util.isBlank(r.closedAt) || !Util.isBlank(r.repliedAt) || !Util.isBlank(r.convertedAt);
}

function isUncertainDraft_(draftId) { return Util.str(draftId).indexOf(DRAFT_UNCERTAIN_PREFIX) === 0; }

/** Statuses that automation must never pick up again. */
const PROTECTED_STATUSES = Object.freeze(['Disqualified', 'Sent', 'Replied', 'Converted', 'Closed']);

const StatusMachine = {
  /** Allowed target statuses from a given status for an actor ('manual' | 'system'). */
  allowedTargets: function (from, actor) {
    const row = TRANSITIONS[from] || {};
    return Object.keys(row).filter(function (to) { return actor === 'system' || row[to] === 'any'; });
  },

  /**
   * @return {{ok: boolean, reason: string, noop: boolean}}
   */
  check: function (record, to, actor) {
    const from = Util.str(record.status) || STATUS.IMPORTED;
    if (from === to) {
      // Re-approving an Approved row refreshes its approval record - but only if it once had
      // a genuine approval (copy edited since). A pasted "Approved" must go through a real transition.
      if (to === STATUS.APPROVED && !Approval.isValid(record)) {
        if (Util.isBlank(record.approvalFingerprint)) return { ok: false, reason: Approval.problem(record) };
        const pre0 = StatusMachine.preconditionFailure_(record, from, to);
        return pre0 ? { ok: false, reason: pre0 } : { ok: true, noop: false, reason: '' };
      }
      return { ok: true, noop: true, reason: '' };
    }
    // Re-approving a Follow-Up Due row after its recipient/copy changed: refresh the approval
    // record in place, keeping the status and send history.
    if (to === STATUS.APPROVED && from === STATUS.FOLLOW_UP_DUE) {
      if (Util.isBlank(record.approvalFingerprint)) return { ok: false, reason: Approval.problem(record) };
      if (lifecycleEnded_(record)) return { ok: false, reason: 'This prospect has a recorded reply, conversion or closure; no further outreach.' };
      if (Approval.isValid(record)) return { ok: true, noop: true, reason: '' };
      const preF = StatusMachine.preconditionFailure_(record, from, to);
      return preF ? { ok: false, reason: preF } : { ok: true, noop: false, reapproveInPlace: true, reason: '' };
    }
    if (!TRANSITIONS[from]) return { ok: false, reason: 'Unknown current status "' + from + '".' };
    if (!TRANSITIONS[to]) return { ok: false, reason: 'Unknown status "' + to + '".' };
    const who = TRANSITIONS[from][to];
    if (!who) {
      const allowed = StatusMachine.allowedTargets(from, 'manual');
      return { ok: false, reason: 'Cannot move from "' + from + '" to "' + to + '". ' +
        (allowed.length ? 'Allowed: ' + allowed.join(', ') + '.' : '"' + from + '" is a final status.') };
    }
    // Manual reconciliation of an uncertain Gmail outcome: the user confirms the draft exists.
    const confirmingUncertain = to === STATUS.DRAFT_CREATED && isUncertainDraft_(record.draftId);
    if (who === 'system' && actor !== 'system' && !confirmingUncertain) {
      return { ok: false, reason: '"' + to + '" is set automatically by ProspectFlow (' + StatusMachine.systemHint_(to) + ').' };
    }
    const pre = StatusMachine.preconditionFailure_(record, from, to);
    if (pre) return { ok: false, reason: pre };
    return { ok: true, noop: false, reason: '' };
  },

  systemHint_: function (to) {
    switch (to) {
      case STATUS.QUALIFIED: return 'use Run Lead Qualification, or move Needs Review -> Qualified';
      case STATUS.AWAITING_AI: return 'use Generate AI Batch Prompt';
      case STATUS.ENRICHED: return 'use Import AI Results';
      case STATUS.DRAFT_CREATED: return 'use Create Gmail Drafts';
      case STATUS.FOLLOW_UP_DUE: return 'use Refresh Follow-Ups';
      default: return 'by automation';
    }
  },

  /** Returns a reason string when a precondition fails, otherwise ''. */
  preconditionFailure_: function (r, from, to) {
    if (to === STATUS.APPROVED) {
      if (from === STATUS.DRAFT_CREATED && Number(r.touchCount || 0) > 0) {
        return 'This prospect has already been emailed; use Follow-Up Due instead.';
      }
      if (!Util.isValidEmail(r.contactEmail)) return 'Cannot approve: contact email is missing or invalid.';
      if (Issues.hasAny(r.dataIssues, ['EXCLUDED_EMAIL_DOMAIN'])) return 'Cannot approve: the email domain is on the excluded list.';
      if (Util.isBlank(r.emailSubject) || Util.isBlank(r.emailBody)) {
        return 'Cannot approve: generate outreach first (ProspectFlow > 5. Generate Outreach).';
      }
      // Validate the copy as it is NOW, not the issue flags stored when it was generated.
      const blocking = Outreach.blockingIssues(r.emailSubject, r.emailBody);
      if (blocking.length) {
        return 'Cannot approve: fix the email first (' + Issues.format(blocking) + ').';
      }
    }
    if (to === STATUS.ENRICHED && from === STATUS.APPROVED && Util.isBlank(r.enrichedAt)) {
      return 'This prospect was never AI-enriched; move it back to Qualified instead.';
    }
    if (to === STATUS.FOLLOW_UP_DUE && from === STATUS.DRAFT_CREATED && !(Number(r.touchCount || 0) > 0)) {
      return 'No email has been sent yet; move it back to Approved instead.';
    }
    if (to === STATUS.DRAFT_CREATED && Util.isBlank(r.draftId)) {
      return 'A Gmail draft ID is required.';
    }
    return '';
  },

  /**
   * Validates and applies a transition to a plain record object (mutates it).
   * @param {Object} record pipeline record
   * @param {string} to target status
   * @param {string} actor 'manual' | 'system'
   * @param {Object} ctx {now: Date, followUpIntervals: number[]}
   * @return {{ok: boolean, reason: string, noop: boolean}}
   */
  apply: function (record, to, actor, ctx) {
    const res = StatusMachine.check(record, to, actor);
    if (!res.ok || res.noop) return res;
    const from = Util.str(record.status) || STATUS.IMPORTED;
    const now = (ctx && ctx.now) || Clock.now();
    if (res.reapproveInPlace) {
      record.approvedAt = now;
      record.approvalFingerprint = Approval.fingerprint(record);
      record.updatedAt = now;
      return res;
    }
    const intervals = (ctx && ctx.followUpIntervals) || [];

    switch (to) {
      case STATUS.QUALIFIED:
        if (Util.isBlank(record.qualifiedAt)) record.qualifiedAt = now;
        if (from === STATUS.AWAITING_AI) { record.aiBatchId = ''; record.aiRequestedAt = ''; }
        break;
      case STATUS.AWAITING_AI:
        record.aiRequestedAt = now;
        break;
      case STATUS.ENRICHED:
        if (Util.isBlank(record.enrichedAt)) record.enrichedAt = now;
        break;
      case STATUS.APPROVED:
        record.approvedAt = now;
        if (from === STATUS.DRAFT_CREATED) StatusMachine.clearDraft_(record);
        record.approvalFingerprint = Approval.fingerprint(record);
        break;
      case STATUS.DRAFT_CREATED:
        record.draftCreatedAt = now;
        if (isUncertainDraft_(record.draftId)) {
          record.draftId = 'confirmed-in-gmail-by-user';
          record.lastError = '';
        }
        break;
      case STATUS.FOLLOW_UP_DUE:
        if (from === STATUS.DRAFT_CREATED) StatusMachine.clearDraft_(record);
        break;
      case STATUS.SENT: {
        const touches = Number(record.touchCount || 0) + 1;
        record.touchCount = touches;
        if (Util.isBlank(record.firstSentAt)) record.firstSentAt = now;
        record.lastSentAt = now;
        record.nextFollowUpAt = StatusMachine.nextFollowUpDate(touches, now, intervals) || '';
        break;
      }
      case STATUS.REPLIED:
        record.repliedAt = now;
        record.nextFollowUpAt = '';
        break;
      case STATUS.CONVERTED:
        record.convertedAt = now;
        record.nextFollowUpAt = '';
        break;
      case STATUS.CLOSED:
        record.closedAt = now;
        record.nextFollowUpAt = '';
        break;
      case STATUS.DISQUALIFIED:
        record.nextFollowUpAt = '';
        break;
      default:
        break;
    }
    // Leaving Approved for anything other than a draft withdraws the approval.
    if (from === STATUS.APPROVED && to !== STATUS.APPROVED && to !== STATUS.DRAFT_CREATED) record.approvalFingerprint = '';
    // Ending the relationship withdraws the approval, so a later status paste cannot revive outreach.
    if ([STATUS.CLOSED, STATUS.DISQUALIFIED, STATUS.REPLIED, STATUS.CONVERTED].indexOf(to) !== -1) record.approvalFingerprint = '';
    record.status = to;
    record.updatedAt = now;
    return res;
  },

  /** Clears draft bookkeeping when a draft was discarded so a new one can be created. */
  clearDraft_: function (record) {
    record.draftId = '';
    record.draftMessageId = '';
    record.draftStage = '';
    record.draftCreatedAt = '';
  },

  /**
   * After the n-th email is sent, the next follow-up is due intervals[n-1] days later.
   * Returns null when the sequence is complete.
   */
  nextFollowUpDate: function (touchCount, sentAt, intervals) {
    const idx = touchCount - 1;
    if (!intervals || idx < 0 || idx >= intervals.length) return null;
    return Util.addDays(sentAt, intervals[idx]);
  },

  /** Draft stage required for the next email: 'initial', 'follow_up_1', ... */
  nextDraftStage: function (record) {
    const touches = Number(record.touchCount || 0);
    return touches === 0 ? DRAFT_STAGE.INITIAL : DRAFT_STAGE.FOLLOW_UP_PREFIX + touches;
  },

  isProtected: function (status) { return PROTECTED_STATUSES.indexOf(status) !== -1; },
};
