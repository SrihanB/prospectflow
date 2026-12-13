/**
 * AiEnrichment.gs
 * Manual "human-in-the-loop" AI enrichment:
 *   1. buildPrompt()       - batch prompt with company data + ICP + strict output schema
 *   2. (user pastes into Claude/ChatGPT and copies the JSON back)
 *   3. parseResponse()     - tolerant JSON extraction (code fences, prose around JSON)
 *   4. validateResult()    - strict schema validation per result
 *   5. assessReliability() - flags unsupported claims, placeholders, low confidence
 *   6. reconcile()         - matches results to prospects + batches, idempotently
 *
 * Privacy: the dedicated contact fields (name, email) are never included. Free-text fields
 * (description, industry, location) are scanned and email addresses, phone numbers and the
 * prospect's own contact name are redacted. Other personal details in free text cannot be
 * detected reliably, so the prompt is shown for review before the user pastes it anywhere.
 * The model writes {{first_name}}; Apps Script fills it in locally.
 *
 * Provider interface (replaceable):
 *   requestEnrichment(batch) -> {mode: 'manual', prompt} | {mode: 'sync', responseText}
 * v1 ships ManualCopyPasteProvider. A future LlmApiProvider would call an LLM API with
 * UrlFetchApp and return {mode: 'sync'}; the response then flows through the exact same
 * parse/validate/reconcile path. See docs/ROADMAP.md.
 */

const AI_CONFIDENCE_RANK = Object.freeze({ low: 1, medium: 2, high: 3 });
const AI_ALLOWED_PLACEHOLDERS = Object.freeze(['first_name', 'company_name', 'org_name', 'org_description', 'sender_name', 'cta', 'signature']);
/** AI flags that make auto mode fall back to the template. */
const AI_RELIABILITY_FLAGS = Object.freeze(['LOW_CONFIDENCE', 'UNSUPPORTED_CLAIM', 'BRACKET_PLACEHOLDER', 'UNKNOWN_PLACEHOLDER', 'CONTAINS_CONTACT_INFO']);
/** Informational notes: recorded on the row but not counted as "flagged for review". */
const AI_INFO_FLAGS = Object.freeze(['INCOMPLETE_INFO']);

function aiResultSchema_() {
  return [
    { key: 'prospect_id', type: 'string', required: true, max: 40 },
    { key: 'company_summary', type: 'string', required: true, max: 1000 },
    { key: 'qualification_score', type: 'score', required: true },
    { key: 'qualification_rationale', type: 'string', required: true, max: 1500 },
    { key: 'potential_opportunity', type: 'string', required: true, max: 1500 },
    { key: 'recommended_service', type: 'string', required: true, max: 120 },
    { key: 'outreach_angle', type: 'string', required: true, max: 600 },
    { key: 'verified_facts', type: 'stringArray', required: false },
    { key: 'inferred_points', type: 'stringArray', required: false },
    { key: 'confidence', type: 'enum', values: ['low', 'medium', 'high'], required: true },
    { key: 'missing_information', type: 'stringArray', required: false },
    { key: 'email_subject', type: 'string', required: true, max: 150 },
    { key: 'email_body', type: 'string', required: true, max: 5000 },
  ];
}

const AiEnrichment = {
  /** Qualified prospects not yet requested, best scores first. */
  selectForBatch: function (records, size) {
    return records
      .filter(function (r) { return r.status === STATUS.QUALIFIED && Util.isBlank(r.aiBatchId) && r.prospectId; })
      .sort(function (a, b) {
        const d = (Number(b.ruleScore) || 0) - (Number(a.ruleScore) || 0);
        return d !== 0 ? d : String(a.prospectId).localeCompare(String(b.prospectId));
      })
      .slice(0, size);
  },

  /**
   * Redacts email addresses, phone numbers (9-15 digits) and the prospect's own contact name
   * from free text. @return {{text: string, count: number}}
   */
  redactFreeText: function (text, r) {
    let count = 0;
    let s = Util.str(text);
    s = s.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, function () { count++; return '(email removed)'; });
    s = s.replace(/\+?\(?\d[\d\s().-]{6,}\d/g, function (m) {
      const digits = m.replace(/\D/g, '').length;
      if (digits < 9 || digits > 15) return m;
      count++; return '(phone removed)';
    });
    const name = Util.str(r && r.contactName);
    if (name.length >= 3) {
      s = s.replace(new RegExp(Util.escapeRegExp(name), 'gi'), function () { count++; return '(contact name removed)'; });
    }
    return { text: s, count: count };
  },

  /** Company-level data only; free text is redacted. Pass counter {n} to count redactions. */
  promptPayload: function (r, counter) {
    const val = function (v) { return Util.isBlank(v) ? null : Util.str(v); };
    const free = function (v) {
      if (Util.isBlank(v)) return null;
      const red = AiEnrichment.redactFreeText(v, r);
      if (counter) counter.n += red.count;
      return red.text;
    };
    return {
      prospect_id: r.prospectId,
      company_name: val(r.companyName),
      website: val(r.website),
      industry: free(r.industry),
      description: free(r.description),
      hq_location: free(r.location),
      employee_count: val(r.employeeCount),
      funding_stage: val(r.fundingStage),
      contact_title: val(r.contactTitle),
      rule_based_suggested_service: val(r.suggestedService),
    };
  },

  /** Number of contact details redacted from the free text of these records. */
  redactionCount: function (records) {
    const counter = { n: 0 };
    records.forEach(function (r) { AiEnrichment.promptPayload(r, counter); });
    return counter.n;
  },

  buildPrompt: function (batchId, records, cfg) {
    const list = function (a) { return a && a.length ? a.join(', ') : '(none specified)'; };
    const schemaExample = {
      batch_id: batchId,
      results: [{
        prospect_id: 'P-0000 (copy exactly)',
        company_summary: '1-2 sentences using only supplied data',
        qualification_score: 'integer 0-100',
        qualification_rationale: 'why this score, referencing the ICP',
        potential_opportunity: 'phrased as a possibility, not a fact',
        recommended_service: 'one of: ' + cfg.SERVICES.join(' | '),
        outreach_angle: 'one sentence',
        verified_facts: ['facts copied or paraphrased from the supplied data only'],
        inferred_points: ['your inferences, clearly speculative'],
        confidence: 'low | medium | high',
        missing_information: ['information that would improve the assessment'],
        email_subject: 'under 60 characters, no clickbait',
        email_body: 'Hi {{first_name}},\\n\\n...\\n\\n{{cta}}',
      }],
    };
    const lines = [
      'You are helping a small consulting team qualify startup prospects and draft first-touch outreach emails.',
      '',
      '## About us',
      '- Organization: ' + cfg.ORG_NAME + ' - ' + cfg.ORG_DESCRIPTION,
      '- Services we offer (recommend ONLY from this list): ' + cfg.SERVICES.join('; '),
      '- Preferred tone: ' + cfg.TONE,
      '',
      '## Ideal customer profile',
      '- Target locations: ' + list(cfg.TARGET_LOCATIONS),
      '- Company size: ' + (cfg.MIN_EMPLOYEES === null ? 0 : cfg.MIN_EMPLOYEES) + '-' + (cfg.MAX_EMPLOYEES === null ? 'any' : cfg.MAX_EMPLOYEES) + ' employees',
      '- Target industries: ' + list(cfg.TARGET_INDUSTRIES),
      '- Excluded industries: ' + list(cfg.EXCLUDED_INDUSTRIES),
      '- Preferred funding stages: ' + list(cfg.TARGET_FUNDING_STAGES),
      '- Decision-maker titles: ' + list(cfg.TARGET_TITLES),
      '',
      '## Rules (follow all of them)',
      '1. Use ONLY the information in the PROSPECT DATA section. Do not browse the web and do not use outside knowledge about these companies.',
      '2. Never invent facts. Do not mention funding amounts, investors, customers, revenue, growth figures, launches, awards, hiring, news or problems that are not in the data. Do not congratulate anyone on anything.',
      '3. Put statements taken directly from the data in "verified_facts". Put your reasoning in "inferred_points". Describe opportunities as possibilities ("may", "possibly"), never as facts.',
      '4. If information is missing, list it in "missing_information" and lower "confidence". Use "low" whenever the description is null.',
      '5. Emails: plain text, under ' + cfg.EMAIL_MAX_WORDS + ' words, specific to the company, no exclamation marks, no emojis, no hype. Do not include a signature - it is added automatically.',
      '6. Start every email body with exactly "Hi {{first_name}}," on its own line. You do not know the contact\'s name; never write a person\'s name, email address or phone number.',
      '7. You may use only these placeholders, which are filled in automatically: ' +
        AI_ALLOWED_PLACEHOLDERS.filter(function (p) { return p !== 'signature'; }).map(function (p) { return '{{' + p + '}}'; }).join(', ') +
        '. End the body with {{cta}} on its own line. Never use other placeholders or brackets such as [Name] or [Company].',
      '8. Avoid these phrases: ' + list(cfg.BANNED_PHRASES) + '.',
      '9. Copy each "prospect_id" exactly. Return exactly one result per prospect.',
    ];
    if (Util.str(cfg.AI_EXTRA_INSTRUCTIONS)) lines.push('10. ' + Util.str(cfg.AI_EXTRA_INSTRUCTIONS));
    lines.push(
      '',
      '## Output format',
      'Return ONLY valid JSON - no markdown code fences, no commentary before or after. Use "\\n" for line breaks inside strings. Structure:',
      JSON.stringify(schemaExample, null, 2),
      '',
      '## PROSPECT DATA (batch ' + batchId + ', ' + records.length + ' prospects; null = not available)',
      JSON.stringify(records.map(function (r) { return AiEnrichment.promptPayload(r); }), null, 2)
    );
    return lines.join('\n');
  },

  /**
   * Extracts JSON from pasted model output. Handles ```json fences, leading/trailing prose,
   * smart quotes around the payload and a top-level array.
   * @return {{ok: boolean, batchId: string, results: Array, error: string}}
   */
  parseResponse: function (text) {
    let s = Util.str(text).replace(/^﻿/, '');
    if (!s) return { ok: false, error: 'The response is empty. Paste the JSON returned by the AI.' };
    const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(s);
    if (fence) s = fence[1].trim();
    const firstObj = s.indexOf('{'), firstArr = s.indexOf('[');
    let start = -1, endChar = '';
    if (firstObj !== -1 && (firstArr === -1 || firstObj < firstArr)) { start = firstObj; endChar = '}'; }
    else if (firstArr !== -1) { start = firstArr; endChar = ']'; }
    if (start === -1) return { ok: false, error: 'No JSON object or array found in the response.' };
    const end = s.lastIndexOf(endChar);
    if (end <= start) return { ok: false, error: 'The JSON appears to be cut off (no closing "' + endChar + '"). Ask the AI to "continue" or use a smaller batch, then paste the complete JSON.' };
    const body = s.slice(start, end + 1);
    let data;
    try {
      data = JSON.parse(body);
    } catch (e) {
      const m = /position (\d+)/.exec(e.message);
      const pos = m ? parseInt(m[1], 10) : -1;
      const near = pos >= 0 ? ' Near: "' + body.slice(Math.max(0, pos - 30), pos + 30).replace(/\s+/g, ' ') + '"' : '';
      return { ok: false, error: 'The response is not valid JSON (' + e.message + ').' + near };
    }
    if (Array.isArray(data)) return { ok: true, batchId: '', results: data };
    if (data && Array.isArray(data.results)) return { ok: true, batchId: Util.str(data.batch_id), results: data.results };
    if (data && data.prospect_id) return { ok: true, batchId: Util.str(data.batch_id), results: [data] };
    return { ok: false, error: 'JSON parsed, but it has no "results" array.' };
  },

  /**
   * Validates and normalizes one result.
   * @return {{errors: string[], value: Object}}
   */
  validateResult: function (raw) {
    const errors = [];
    const value = {};
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { errors: ['Result is not a JSON object.'], value: value };
    aiResultSchema_().forEach(function (f) {
      const v = raw[f.key];
      const missing = v === undefined || v === null || (typeof v === 'string' && !v.trim());
      if (missing) {
        if (f.required) errors.push('Missing "' + f.key + '".');
        value[f.key] = f.type === 'stringArray' ? [] : '';
        return;
      }
      switch (f.type) {
        case 'string':
          if (typeof v !== 'string' && typeof v !== 'number') { errors.push('"' + f.key + '" must be text.'); return; }
          value[f.key] = String(v).trim();
          if (f.max && value[f.key].length > f.max) errors.push('"' + f.key + '" is too long (' + value[f.key].length + ' > ' + f.max + ' characters).');
          break;
        case 'score': {
          const n = typeof v === 'number' ? v : (/^\s*\d+(\.\d+)?\s*$/.test(String(v)) ? Number(v) : NaN);
          if (isNaN(n)) { errors.push('"' + f.key + '" must be a number 0-100 (got "' + Util.truncate(v, 20) + '").'); return; }
          if (n < 0 || n > 100) { errors.push('"' + f.key + '" must be between 0 and 100 (got ' + n + ').'); return; }
          value[f.key] = Math.round(n);
          break;
        }
        case 'enum': {
          const e = String(v).trim().toLowerCase();
          if (f.values.indexOf(e) === -1) { errors.push('"' + f.key + '" must be one of ' + f.values.join('/') + ' (got "' + Util.truncate(v, 20) + '").'); return; }
          value[f.key] = e;
          break;
        }
        case 'stringArray': {
          const arr = Array.isArray(v) ? v : [v];
          if (arr.some(function (x) { return typeof x !== 'string' && typeof x !== 'number'; })) { errors.push('"' + f.key + '" must be a list of text items.'); return; }
          value[f.key] = arr.map(function (x) { return String(x).trim(); }).filter(Boolean);
          break;
        }
      }
    });
    return { errors: errors, value: value };
  },

  /** Text supplied to the AI for this prospect - the only legitimate source of facts. */
  suppliedText_: function (r) {
    return [r.companyName, r.website, r.industry, r.description, r.location, r.employeeCount, r.fundingStage, r.contactTitle]
      .map(Util.str).join(' ').toLowerCase();
  },

  /**
   * Heuristic hallucination guard. Flags numbers, money, percentages and years that do not
   * appear in the supplied data, funding talk when no funding stage was supplied, and
   * congratulations / "recent X" claims that the model cannot have verified.
   * @return {string[]} human-readable problems ([] when none)
   */
  detectUnsupportedClaims: function (text, r) {
    const problems = [];
    const t = Util.str(text);
    if (!t) return problems;
    const supplied = AiEnrichment.suppliedText_(r);
    const suppliedDigits = supplied.replace(/[^0-9 ]/g, ' ');
    const numberRe = /(\$\s?\d[\d,.]*\s?(?:k|m|mm|b|bn|million|billion|thousand)?\b|\b\d[\d,.]*\s?(?:%|percent\b|x\b|k\b|m\b|million\b|billion\b)|\b(?:19|20)\d{2}\b)/gi;
    let m;
    while ((m = numberRe.exec(t)) !== null) {
      const digits = m[0].replace(/[^0-9]/g, '');
      if (digits && !new RegExp('(^|\\D)' + digits + '(\\D|$)').test(suppliedDigits)) {
        problems.push('mentions "' + m[0].trim() + '", which is not in the supplied data');
      }
    }
    if (Util.isBlank(r.fundingStage) && /\b(raised|raising|funding round|investors?|backed by|valuation|series [a-f]\b|seed round)/i.test(t)) {
      problems.push('mentions funding, but no funding stage was supplied');
    }
    if (/\bcongrat/i.test(t)) problems.push('congratulates the prospect on something - verify it is real');
    const recent = /\brecent(?:ly)?\s+(launch(?:ed)?|raise[d]?|funding|announce(?:ment|d)?|expansion|hire[sd]?|acquisition|award|partnership|growth)/i.exec(t);
    if (recent) problems.push('refers to a recent "' + recent[1] + '" that was not in the supplied data');
    return Util.uniq(problems);
  },

  /** Returns AI flags (issue objects) for a validated result. */
  assessReliability: function (v, r, cfg) {
    const flags = [];
    const minRank = AI_CONFIDENCE_RANK[Util.str(cfg.AI_MIN_CONFIDENCE).toLowerCase()] || 2;
    if ((AI_CONFIDENCE_RANK[v.confidence] || 0) < minRank) {
      flags.push(Issues.make('LOW_CONFIDENCE', 'AI confidence is ' + v.confidence));
    }
    if (v.missing_information && v.missing_information.length) {
      flags.push(Issues.make('INCOMPLETE_INFO', 'AI noted missing info: ' + Util.truncate(v.missing_information.join(', '), 160)));
    }
    const offered = cfg.SERVICES.map(function (s) { return s.toLowerCase(); });
    if (offered.indexOf(Util.str(v.recommended_service).toLowerCase()) === -1) {
      flags.push(Issues.make('SERVICE_NOT_OFFERED', '"' + Util.truncate(v.recommended_service, 40) + '" is not in SERVICES; the rule-based service will be used'));
    }
    const copy = v.email_subject + '\n' + v.email_body + '\n' + v.company_summary;
    const claims = AiEnrichment.detectUnsupportedClaims(copy, r);
    if (claims.length) flags.push(Issues.make('UNSUPPORTED_CLAIM', claims.join('; ')));
    if (/\[[^\]\n]{2,40}\]/.test(v.email_subject + v.email_body)) {
      flags.push(Issues.make('BRACKET_PLACEHOLDER', 'Email contains a bracket placeholder such as [Name]'));
    }
    const unknown = Util.uniq((v.email_subject + v.email_body).match(/\{\{\s*([^}|]+?)\s*(\|[^}]*)?\}\}/g) || [])
      .map(function (p) { return p.replace(/[{}\s]/g, '').split('|')[0]; })
      .filter(function (p) { return AI_ALLOWED_PLACEHOLDERS.indexOf(p) === -1; });
    if (unknown.length) flags.push(Issues.make('UNKNOWN_PLACEHOLDER', 'Unknown placeholder(s): ' + unknown.join(', ')));
    if (/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/.test(v.email_body) || /\+?\d[\d\s().-]{8,}\d/.test(v.email_body)) {
      flags.push(Issues.make('CONTAINS_CONTACT_INFO', 'Email body contains an email address or phone number'));
    }
    if (!/\{\{\s*first_name\s*\}\}/.test(v.email_body)) {
      flags.push(Issues.make('NO_GREETING_PLACEHOLDER', 'Email body does not use {{first_name}}'));
    }
    if (!Util.isBlank(r.ruleScore) && Math.abs(Number(r.ruleScore) - v.qualification_score) >= 40) {
      flags.push(Issues.make('SCORE_DIVERGENCE', 'AI score ' + v.qualification_score + ' vs rule score ' + r.ruleScore));
    }
    return flags;
  },

  /**
   * Matches parsed results to prospects. Pure: returns decisions, mutates nothing.
   * @param {{batchId, results}} parsed
   * @param {Array} records pipeline records
   * @param {Object} batchesById {batchId: batchRecord}
   * @return {{fatal: string, outcomes: Array<{index, prospectId, action, reasons: string[], record, value, flags}>}}
   *   action: accept | reject | skip
   */
  reconcile: function (parsed, records, batchesById, cfg) {
    if (parsed.batchId && !batchesById[parsed.batchId]) {
      return { fatal: 'Unknown batch_id "' + parsed.batchId + '". Paste the response for a batch listed on the AI Enrichment sheet.', outcomes: [] };
    }
    const byId = {};
    records.forEach(function (r) { if (r.prospectId) byId[r.prospectId] = r; });
    const seen = {};
    const outcomes = [];
    parsed.results.forEach(function (raw, i) {
      const id = raw && typeof raw === 'object' ? Util.str(raw.prospect_id).toUpperCase() : '';
      const out = { index: i, prospectId: id, action: 'reject', reasons: [] };
      outcomes.push(out);
      if (!id) { out.reasons.push('Missing "prospect_id".'); return; }
      if (seen[id]) { out.reasons.push('Duplicate result for ' + id + ' in this response; only the first is used.'); return; }
      seen[id] = true;
      const r = byId[id];
      if (!r) { out.reasons.push('No prospect with ID ' + id + ' exists.'); return; }
      out.record = r;
      if (parsed.batchId && Util.str(r.aiBatchId) !== parsed.batchId) {
        out.reasons.push(id + ' is not part of batch ' + parsed.batchId + (r.aiBatchId ? ' (it belongs to ' + r.aiBatchId + ')' : '') + '.');
        return;
      }
      if (r.status === STATUS.ENRICHED || (!Util.isBlank(r.enrichedAt) && r.status !== STATUS.AWAITING_AI)) {
        out.action = 'skip';
        out.reasons.push('Already enriched - result ignored (re-importing is safe).');
        return;
      }
      if (r.status !== STATUS.AWAITING_AI) {
        out.reasons.push(id + ' is not awaiting AI enrichment (status: ' + r.status + ').');
        return;
      }
      const v = AiEnrichment.validateResult(raw);
      if (v.errors.length) { out.reasons = out.reasons.concat(v.errors); return; }
      out.action = 'accept';
      out.value = v.value;
      out.flags = AiEnrichment.assessReliability(v.value, r, cfg);
    });
    return { fatal: '', outcomes: outcomes };
  },

  /** Applies an accepted result to a record (mutates). */
  applyResult: function (r, v, flags, now) {
    r.aiScore = v.qualification_score;
    r.aiConfidence = v.confidence;
    r.aiSummary = v.company_summary;
    r.aiRationale = v.qualification_rationale;
    r.aiOpportunity = v.potential_opportunity;
    r.aiService = v.recommended_service;
    r.aiAngle = v.outreach_angle;
    r.aiVerifiedFacts = (v.verified_facts || []).join('\n');
    r.aiInferred = (v.inferred_points || []).join('\n');
    r.aiMissingInfo = (v.missing_information || []).join('\n');
    r.aiSubject = v.email_subject;
    r.aiBody = v.email_body;
    // Informational notes (INCOMPLETE_INFO) are not written to AI Flags: the details already live in
    // the AI Missing Info column, and listing them on every row buried the real warnings.
    r.aiFlags = Issues.format(flags.filter(function (f) { return AI_INFO_FLAGS.indexOf(f.code) === -1; }));
    r.enrichedAt = now;
    return StatusMachine.apply(r, STATUS.ENRICHED, 'system', { now: now });
  },

  isReliable: function (r) {
    return !Util.isBlank(r.aiBody) && !Issues.hasAny(r.aiFlags, AI_RELIABILITY_FLAGS);
  },
};

// ---------------- Providers ----------------

function ManualCopyPasteProvider_() { this.name = 'manual_copy_paste'; }
ManualCopyPasteProvider_.prototype.requestEnrichment = function (batch) {
  return { mode: 'manual', prompt: batch.prompt };
};

/** Extension point - not implemented in v1 (no paid API calls). */
function LlmApiProvider_() { this.name = 'llm_api'; }
LlmApiProvider_.prototype.requestEnrichment = function () {
  throw new UserError('The llm_api provider is a documented extension point and is not implemented in v1. Set ENRICHMENT_PROVIDER to manual_copy_paste.');
};

function getEnrichmentProvider_(name) {
  switch (Util.str(name) || 'manual_copy_paste') {
    case 'manual_copy_paste': return new ManualCopyPasteProvider_();
    case 'llm_api': return new LlmApiProvider_();
    default: throw new UserError('Unknown ENRICHMENT_PROVIDER "' + name + '".');
  }
}

// ---------------- Orchestrators ----------------

function newBatchId_(existingIds, now) {
  const base = 'B-' + Utilities.formatDate(now, Session.getScriptTimeZone(), 'yyyyMMdd-HHmmss');
  let id = base, n = 2;
  while (existingIds.indexOf(id) !== -1) id = base + '-' + (n++);
  return id;
}

/**
 * Creates the next AI batch: selects prospects, builds the prompt, marks them Awaiting AI
 * Enrichment and records the batch. @return {{batchId, prompt, count, summary}}
 */
function generateAiBatch_(ss) {
  return withDocumentLock_(function () {
    const cfg = ConfigService.load(ss);
    const run = Runs.start('ai-prompt');
    const now = Clock.now();
    const pipeline = Table.open(ss.getSheetByName(SHEETS.PIPELINE), PIPELINE_SCHEMA);
    const records = pipeline.records();
    const selected = AiEnrichment.selectForBatch(records, cfg.AI_BATCH_SIZE);
    const pendingElsewhere = records.filter(function (r) { return r.status === STATUS.AWAITING_AI; }).length;
    if (!selected.length) {
      run.info('AI', 'No Qualified prospects are waiting for enrichment.');
      const s = run.finish(ss, 'Nothing to do', 'No Qualified prospects without an AI batch.');
      return { batchId: '', prompt: '', count: 0, pendingElsewhere: pendingElsewhere, summary: s };
    }
    const batchSheet = ss.getSheetByName(SHEETS.AI);
    const batches = Table.open(batchSheet, AI_BATCH_SCHEMA);
    const batchId = newBatchId_(batches.records().map(function (b) { return Util.str(b.batchId); }), now);
    const prompt = AiEnrichment.buildPrompt(batchId, selected, cfg);
    const provider = getEnrichmentProvider_(cfg.ENRICHMENT_PROVIDER);
    const request = provider.requestEnrichment({ batchId: batchId, prompt: prompt, records: selected });

    selected.forEach(function (r) {
      r.aiBatchId = batchId;
      const res = StatusMachine.apply(r, STATUS.AWAITING_AI, 'system', { now: now });
      pipeline.markDirty(r);
      run.count('processed');
      if (res.ok) run.count('succeeded'); else { run.count('failed'); run.warn('AI', res.reason, r.prospectId); }
    });
    pipeline.commit();
    batches.append([{
      batchId: batchId, status: AI_BATCH_STATUS.AWAITING, createdAt: now,
      prospectIds: selected.map(function (r) { return r.prospectId; }).join(', '),
      requested: selected.length, accepted: 0, rejected: 0, flagged: 0, lastImportAt: '',
      prompt: Util.truncate(prompt, 49000), lastResponse: '',
    }]);
    batches.commit();
    const redactions = AiEnrichment.redactionCount(selected);
    run.info('AI', 'Created batch ' + batchId + ' with ' + selected.length + ' prospects (' + prompt.length + ' characters). Contact fields excluded; ' +
      redactions + ' contact detail(s) redacted from free text.');
    const summary = run.finish(ss, 'Success', 'Batch ' + batchId + ': ' + selected.length + ' prospects.');
    return { batchId: batchId, prompt: request.prompt || prompt, count: selected.length, redactions: redactions, pendingElsewhere: pendingElsewhere, summary: summary };
  });
}

/** Most recent batch still awaiting a response (for "Show Latest AI Prompt"). */
function latestPendingBatch_(ss) {
  const batches = Table.open(ss.getSheetByName(SHEETS.AI), AI_BATCH_SCHEMA).records()
    .filter(function (b) { return b.batchId && (b.status === AI_BATCH_STATUS.AWAITING || b.status === AI_BATCH_STATUS.PARTIAL); });
  return batches.length ? batches[batches.length - 1] : null;
}

/**
 * Imports pasted AI output. Safe to run repeatedly with the same text.
 * @return {{ok, error, accepted, rejected, skipped, flagged, outcomes, summary}}
 */
function importAiResults_(ss, responseText) {
  return withDocumentLock_(function () {
    const cfg = ConfigService.load(ss);
    const run = Runs.start('ai-import');
    const now = Clock.now();
    const parsed = AiEnrichment.parseResponse(responseText);
    if (!parsed.ok) {
      run.count('failed');
      // Rejected input is logged as WARN: it is a validation outcome, not a processing error.
      run.warn('AI', 'Response rejected: ' + parsed.error, '', { preview: Util.truncate(responseText, 300) });
      const s = run.finish(ss, 'Rejected', parsed.error);
      return { ok: false, error: parsed.error, outcomes: [], summary: s };
    }
    const pipeline = Table.open(ss.getSheetByName(SHEETS.PIPELINE), PIPELINE_SCHEMA);
    const batchTable = Table.open(ss.getSheetByName(SHEETS.AI), AI_BATCH_SCHEMA);
    const batchesById = {};
    batchTable.records().forEach(function (b) { if (b.batchId) batchesById[Util.str(b.batchId)] = b; });
    const rec = AiEnrichment.reconcile(parsed, pipeline.records(), batchesById, cfg);
    if (rec.fatal) {
      run.count('failed');
      run.warn('AI', rec.fatal);
      const s = run.finish(ss, 'Rejected', rec.fatal);
      return { ok: false, error: rec.fatal, outcomes: [], summary: s };
    }
    const tally = { accepted: 0, rejected: 0, skipped: 0, flagged: 0 };
    const touchedBatches = {};
    rec.outcomes.forEach(function (o) {
      run.count('processed');
      if (o.record && o.record.aiBatchId) touchedBatches[o.record.aiBatchId] = touchedBatches[o.record.aiBatchId] || { accepted: 0, rejected: 0, flagged: 0 };
      const tb = o.record && o.record.aiBatchId ? touchedBatches[o.record.aiBatchId] : null;
      if (o.action === 'accept') {
        const res = AiEnrichment.applyResult(o.record, o.value, o.flags, now);
        pipeline.markDirty(o.record);
        if (!res.ok) {
          o.action = 'reject'; o.reasons.push(res.reason);
        } else {
          tally.accepted++; run.count('succeeded');
          if (tb) tb.accepted++;
          const reviewFlags = o.flags.filter(function (f) { return AI_INFO_FLAGS.indexOf(f.code) === -1; });
          if (reviewFlags.length) {
            tally.flagged++; if (tb) tb.flagged++;
            o.reasons = reviewFlags.map(function (f) { return f.code + ': ' + f.message; });
            run.warn('AI', 'Enriched with flags: ' + Issues.format(reviewFlags), o.prospectId);
          } else {
            o.reasons = [];
            run.info('AI', 'Enriched (' + o.value.confidence + ' confidence, AI score ' + o.value.qualification_score + ').', o.prospectId);
          }
          return;
        }
      }
      if (o.action === 'skip') {
        tally.skipped++; run.count('skipped');
        run.info('AI', o.reasons.join('; '), o.prospectId);
        return;
      }
      tally.rejected++; run.count('failed');
      if (tb) tb.rejected++;
      run.warn('AI', 'Result #' + (o.index + 1) + ' rejected: ' + o.reasons.join('; '), o.prospectId);
    });
    pipeline.commit();

    // Update batch bookkeeping.
    const awaitingByBatch = {};
    pipeline.records().forEach(function (r) {
      if (r.status === STATUS.AWAITING_AI && r.aiBatchId) awaitingByBatch[r.aiBatchId] = (awaitingByBatch[r.aiBatchId] || 0) + 1;
    });
    Object.keys(touchedBatches).forEach(function (id) {
      const b = batchesById[id];
      if (!b) return;
      const t = touchedBatches[id];
      batchTable.update(b, {
        accepted: (Number(b.accepted) || 0) + t.accepted,
        rejected: (Number(b.rejected) || 0) + t.rejected,
        flagged: (Number(b.flagged) || 0) + t.flagged,
        lastImportAt: now,
        lastResponse: Util.truncate(responseText, 45000),
        status: awaitingByBatch[id] ? AI_BATCH_STATUS.PARTIAL : AI_BATCH_STATUS.COMPLETE,
      });
    });
    batchTable.commit();

    const text = tally.accepted + ' accepted (' + tally.flagged + ' flagged for review), ' + tally.rejected + ' rejected, ' + tally.skipped + ' already imported.';
    const s = run.finish(ss, tally.rejected ? 'Completed with rejected results' : 'Success', text);
    return {
      ok: true, error: '', accepted: tally.accepted, rejected: tally.rejected, skipped: tally.skipped, flagged: tally.flagged,
      outcomes: rec.outcomes.map(function (o) { return { index: o.index + 1, prospectId: o.prospectId, action: o.action, reasons: o.reasons }; }),
      summary: s,
    };
  });
}

/** Moves prospects stuck in Awaiting AI Enrichment back to Qualified (e.g. a lost prompt). */
function releasePendingAi_(ss) {
  return withDocumentLock_(function () {
    const run = Runs.start('ai-release');
    const now = Clock.now();
    const pipeline = Table.open(ss.getSheetByName(SHEETS.PIPELINE), PIPELINE_SCHEMA);
    const released = {};
    pipeline.records().forEach(function (r) {
      if (r.status !== STATUS.AWAITING_AI) return;
      const batch = r.aiBatchId;
      const res = StatusMachine.apply(r, STATUS.QUALIFIED, 'system', { now: now });
      pipeline.markDirty(r);
      run.count('processed');
      if (res.ok) { run.count('succeeded'); released[batch] = true; } else { run.count('failed'); run.warn('AI', res.reason, r.prospectId); }
    });
    pipeline.commit();
    const batchTable = Table.open(ss.getSheetByName(SHEETS.AI), AI_BATCH_SCHEMA);
    batchTable.records().forEach(function (b) {
      if (released[b.batchId]) batchTable.update(b, { status: AI_BATCH_STATUS.RELEASED });
    });
    batchTable.commit();
    run.info('AI', 'Released ' + run.counts.succeeded + ' prospects back to Qualified.');
    return run.finish(ss, 'Success', 'Released ' + run.counts.succeeded + ' prospects.');
  });
}
