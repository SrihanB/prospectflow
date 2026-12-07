/**
 * Qualification.gs
 * Deterministic, explainable, rule-based lead scoring. Works with no AI at all.
 *
 * Score = sum of weights for matched criteria, normalized to 0-100.
 * Each criterion is one of: match | miss | unknown (data not available).
 * Unknowns are NOT treated as misses: if the score would reach the qualify threshold had
 * the unknowns matched, the prospect goes to Needs Review rather than being discarded.
 * Hard exclusions (excluded industry, keyword, size, domain) always disqualify.
 */

const Qualification = {
  /** Normalizes a job title or keyword for comparison ("VP of Marketing" -> "vp marketing"). */
  normTitle_: function (s) {
    return Util.str(s).toLowerCase().replace(/\bof\b/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
  },

  /**
   * @param {Object} r pipeline record
   * @param {Object} cfg
   * @return {{score:number, raw:number, max:number, potential:number, criteria:Array, exclusions:string[], suggestedService:string}}
   */
  score: function (r, cfg) {
    const criteria = [];
    const exclusions = [];
    const add = function (name, weight, result, detail) {
      criteria.push({ name: name, weight: weight, result: result, points: result === 'match' ? weight : 0, detail: detail || '' });
    };

    // Location
    const loc = Util.str(r.location);
    if (!loc) add('location', cfg.WEIGHT_LOCATION, 'unknown');
    else {
      const hit = cfg.TARGET_LOCATIONS.filter(function (t) { return Util.containsPhrase(loc, t); })[0];
      add('location', cfg.WEIGHT_LOCATION, hit ? 'match' : 'miss', hit ? hit : loc);
    }

    // Company size
    const size = Util.parseEmployeeCount(r.employeeCount);
    if (!size) add('size', cfg.WEIGHT_SIZE, 'unknown');
    else {
      const min = cfg.MIN_EMPLOYEES === null ? 0 : cfg.MIN_EMPLOYEES;
      const max = cfg.MAX_EMPLOYEES === null ? Infinity : cfg.MAX_EMPLOYEES;
      const inRange = size.max >= min && size.min <= max;
      add('size', cfg.WEIGHT_SIZE, inRange ? 'match' : 'miss', size.display + (inRange ? '' : ' (target ' + min + '-' + (max === Infinity ? '∞' : max) + ')'));
      if (cfg.EXCLUDE_ABOVE_EMPLOYEES !== null && size.min > cfg.EXCLUDE_ABOVE_EMPLOYEES) {
        exclusions.push('more than ' + cfg.EXCLUDE_ABOVE_EMPLOYEES + ' employees');
      }
    }

    // Industry
    const ind = Util.str(r.industry);
    if (!ind) add('industry', cfg.WEIGHT_INDUSTRY, 'unknown');
    else {
      const hit = cfg.TARGET_INDUSTRIES.filter(function (t) { return Util.containsPhrase(ind, t) || Util.containsPhrase(t, ind); })[0];
      add('industry', cfg.WEIGHT_INDUSTRY, hit ? 'match' : 'miss', hit || ind);
      const ex = cfg.EXCLUDED_INDUSTRIES.filter(function (t) { return Util.containsPhrase(ind, t); })[0];
      if (ex) exclusions.push('excluded industry (' + ex + ')');
    }

    // Funding stage
    const fund = Util.slug(r.fundingStage);
    if (!fund) add('funding', cfg.WEIGHT_FUNDING, 'unknown');
    else {
      const hit = cfg.TARGET_FUNDING_STAGES.filter(function (t) { return Util.slug(t) === fund; })[0];
      add('funding', cfg.WEIGHT_FUNDING, hit ? 'match' : 'miss', Util.str(r.fundingStage));
    }

    // Decision-maker title
    const title = Qualification.normTitle_(r.contactTitle);
    if (!title) add('title', cfg.WEIGHT_TITLE, 'unknown');
    else {
      const hit = cfg.TARGET_TITLES.filter(function (t) { return Util.containsPhrase(title, Qualification.normTitle_(t)); })[0];
      add('title', cfg.WEIGHT_TITLE, hit ? 'match' : 'miss', Util.str(r.contactTitle));
    }

    // Keyword / domain exclusions
    const text = Util.str(r.companyName) + ' \n ' + Util.str(r.description);
    cfg.EXCLUSION_KEYWORDS.forEach(function (k) { if (Util.containsPhrase(text, k)) exclusions.push('keyword "' + k + '"'); });
    if (Issues.hasAny(r.dataIssues, ['EXCLUDED_EMAIL_DOMAIN'])) exclusions.push('email domain on do-not-contact list');

    const max = criteria.reduce(function (a, c) { return a + c.weight; }, 0);
    const raw = criteria.reduce(function (a, c) { return a + c.points; }, 0);
    const unknownWeight = criteria.filter(function (c) { return c.result === 'unknown'; })
      .reduce(function (a, c) { return a + c.weight; }, 0);
    const norm = function (x) { return max ? Math.round((x / max) * 100) : 0; };

    return {
      score: norm(raw), raw: raw, max: max, potential: norm(raw + unknownWeight),
      criteria: criteria, exclusions: exclusions,
      suggestedService: Qualification.suggestService(r, cfg),
    };
  },

  suggestService: function (r, cfg) {
    const ind = Util.str(r.industry);
    const desc = Util.str(r.description);
    for (let i = 0; i < cfg.SERVICE_RULES.length; i++) {
      const rule = cfg.SERVICE_RULES[i];
      if (Util.containsPhrase(ind, rule.key) || Util.containsPhrase(desc, rule.key)) return rule.value;
    }
    return cfg.DEFAULT_SERVICE;
  },

  /**
   * @return {{status: string, notes: string}}
   */
  decide: function (s, r, cfg) {
    const by = function (result) {
      return s.criteria.filter(function (c) { return c.result === result; })
        .map(function (c) { return c.name + (c.detail && result === 'miss' ? ' (' + c.detail + ')' : ''); });
    };
    const parts = ['Score ' + s.score + '/100'];
    const matched = by('match'), missed = by('miss'), unknown = by('unknown');
    if (matched.length) parts.push('Matched: ' + matched.join(', '));
    if (missed.length) parts.push('Missed: ' + missed.join(', '));
    if (unknown.length) parts.push('Unknown: ' + unknown.join(', '));

    if (s.exclusions.length) {
      return { status: STATUS.DISQUALIFIED, notes: 'Excluded: ' + s.exclusions.join('; ') + ' | ' + parts.join(' | ') };
    }
    const blocking = Issues.parse(r.dataIssues).filter(function (i) { return BLOCKING_DATA_ISSUES.indexOf(i.code) !== -1; });
    if (s.score >= cfg.QUALIFY_THRESHOLD) {
      if (blocking.length) {
        return { status: STATUS.NEEDS_REVIEW, notes: 'Good fit, but needs review: ' + blocking.map(function (i) { return i.message; }).join('; ') + ' | ' + parts.join(' | ') };
      }
      return { status: STATUS.QUALIFIED, notes: parts.join(' | ') };
    }
    if (s.score >= cfg.REVIEW_THRESHOLD) {
      return { status: STATUS.NEEDS_REVIEW, notes: 'Borderline fit | ' + parts.join(' | ') };
    }
    if (s.potential >= cfg.QUALIFY_THRESHOLD) {
      return { status: STATUS.NEEDS_REVIEW, notes: 'Insufficient data to decide (could score ' + s.potential + ') | ' + parts.join(' | ') };
    }
    return { status: STATUS.DISQUALIFIED, notes: 'Below threshold | ' + parts.join(' | ') };
  },

  /**
   * Re-runs field validation on an existing record (after a user fixed data), keeping
   * issues that only ingestion can determine (duplicate company).
   */
  revalidate: function (r, cfg, now) {
    const c = Ingestion.normalize({
      companyName: r.companyName, website: r.website, industry: r.industry, description: r.description,
      location: r.location, employeeCount: r.employeeCount, fundingStage: r.fundingStage,
      contactName: r.contactName, contactTitle: r.contactTitle, contactEmail: r.contactEmail,
      dataOrigin: r.dataOrigin, source: r.source, dateImported: r.dateImported,
    }, cfg, now);
    const keep = Issues.parse(r.dataIssues).filter(function (i) { return i.code === 'DUPLICATE_COMPANY'; });
    const keys = Ingestion.companyKeys(c, cfg);
    return {
      dataIssues: Issues.format(c.fatal.concat(c.issues).concat(keep)),
      contactEmail: c.contactEmail,
      companyKey: Ingestion.formatCompanyKey(keys),
      contactKey: Ingestion.contactKey(c, keys),
    };
  },
};

/** Statuses the main qualification action processes. */
const QUALIFY_INPUT_STATUSES = Object.freeze(['Imported']);
/** Statuses "Re-qualify selected rows" may process (anything before outreach starts). */
const REQUALIFY_ALLOWED_STATUSES = Object.freeze(['Imported', 'Needs Review', 'Qualified', 'Disqualified', 'Error']);

/**
 * Applies a qualification decision to a record via the state machine.
 * Some moves (Disqualified -> Qualified, Error -> Qualified) are not direct transitions,
 * so they route via Needs Review - the same path a user would take.
 */
function applyQualification_(r, decision, score, now) {
  r.ruleScore = score.score;
  r.qualificationNotes = decision.notes;
  r.suggestedService = score.suggestedService;
  r.updatedAt = now;
  let res = StatusMachine.apply(r, decision.status, 'system', { now: now });
  if (!res.ok && r.status !== STATUS.NEEDS_REVIEW &&
      StatusMachine.check(r, STATUS.NEEDS_REVIEW, 'system').ok &&
      TRANSITIONS[STATUS.NEEDS_REVIEW][decision.status]) {
    StatusMachine.apply(r, STATUS.NEEDS_REVIEW, 'system', { now: now });
    res = StatusMachine.apply(r, decision.status, 'system', { now: now });
  }
  return res;
}

/**
 * Orchestrator. mode 'new' = all Imported rows; mode 'selected' = given row numbers
 * (re-validates data first, so fixing an email and re-qualifying works).
 */
function qualifyProspects_(ss, opts) {
  const options = opts || {};
  return withDocumentLock_(function () {
    const cfg = ConfigService.load(ss);
    const run = Runs.start(options.rows ? 'requalify' : 'qualify', { maxRuntimeMs: cfg.MAX_RUNTIME_SECONDS * 1000 });
    const now = Clock.now();
    const pipeline = Table.open(ss.getSheetByName(SHEETS.PIPELINE), PIPELINE_SCHEMA);
    const tally = {};
    let targets;
    if (options.rows) {
      targets = pipeline.records().filter(function (r) { return options.rows.indexOf(r._row) !== -1 && r.prospectId; });
    } else {
      targets = pipeline.records().filter(function (r) { return QUALIFY_INPUT_STATUSES.indexOf(r.status) !== -1; });
    }
    if (!targets.length) {
      run.info('Qualification', options.rows ? 'No pipeline rows selected.' : 'No prospects with status Imported.');
      return run.finish(ss, 'Nothing to do', 'No prospects to qualify.');
    }
    for (let i = 0; i < targets.length; i++) {
      if (run.outOfTime()) break;
      const r = targets[i];
      run.count('processed');
      if (options.rows && REQUALIFY_ALLOWED_STATUSES.indexOf(r.status) === -1) {
        run.count('skipped');
        run.warn('Qualification', 'Not re-qualified: status "' + r.status + '" is past qualification.', r.prospectId);
        continue;
      }
      try {
        if (options.rows) Object.assign(r, Qualification.revalidate(r, cfg, now));
        const score = Qualification.score(r, cfg);
        const decision = Qualification.decide(score, r, cfg);
        const res = applyQualification_(r, decision, score, now);
        pipeline.markDirty(r);
        if (!res.ok) {
          run.count('failed');
          run.warn('Qualification', res.reason, r.prospectId);
          continue;
        }
        tally[r.status] = (tally[r.status] || 0) + 1;
        run.count('succeeded');
        run.info('Qualification', r.status + ' - ' + decision.notes, r.prospectId);
      } catch (e) {
        run.count('failed');
        r.lastError = 'Qualification: ' + e.message;
        pipeline.markDirty(r);
        run.error('Qualification', e.message, r.prospectId);
      }
    }
    pipeline.commit();
    const summary = Object.keys(tally).map(function (k) { return tally[k] + ' ' + k; }).join(', ') || 'No changes';
    return run.finish(ss, null, summary + '.');
  });
}
