/**
 * Outreach.gs
 * Email generation in two modes plus a quality linter.
 *
 *  template - Templates sheet + spreadsheet variables. No AI dependency.
 *  ai       - AI-drafted subject/body, with placeholders filled locally.
 *  auto     - AI copy when the AI result is reliable (no reliability flags), else template.
 *
 * Placeholders: {{name}} or {{name|fallback text}}. Unknown or empty placeholders (other
 * than the optional ones) are reported as UNRESOLVED_PLACEHOLDER, which blocks approval -
 * a half-filled "Hi {{first_name}}" can never reach a draft.
 */

const OPTIONAL_TEMPLATE_VARS = Object.freeze(['personalization_line', 'location_phrase', 'ai_angle']);

const Outreach = {
  /** Service to pitch: AI recommendation if it is one we offer, else rule-based, else default. */
  pickService: function (r, cfg) {
    const offered = cfg.SERVICES.map(function (s) { return s.toLowerCase(); });
    const ai = Util.str(r.aiService);
    if (ai && offered.indexOf(ai.toLowerCase()) !== -1) return cfg.SERVICES[offered.indexOf(ai.toLowerCase())];
    return Util.str(r.suggestedService) || cfg.DEFAULT_SERVICE;
  },

  /** First sentence of the description, phrased as "I read that ...". '' when no description. */
  personalizationLine: function (r) {
    const desc = Util.str(r.description);
    if (!desc) return '';
    const m = /^[\s\S]*?[.!?](\s|$)/.exec(desc);
    let sentence = (m ? m[0] : desc).trim();
    if (!/[.!?]$/.test(sentence)) sentence += '.';
    const companyFirst = Util.str(r.companyName).split(/\s+/)[0] || '';
    if (sentence.indexOf(companyFirst) !== 0) sentence = sentence.charAt(0).toLowerCase() + sentence.slice(1);
    return 'I read that ' + sentence;
  },

  buildVariables: function (r, cfg) {
    const service = Outreach.pickService(r, cfg);
    const city = Util.str(r.location).split(',')[0].trim();
    return {
      first_name: Util.firstNameOf(r.contactName) || cfg.GREETING_FALLBACK,
      company_name: Util.str(r.companyName),
      industry: Util.str(r.industry),
      city: city,
      location_phrase: city && !/^remote$/i.test(city) ? ' in ' + city : '',
      contact_title: Util.str(r.contactTitle),
      service: service,
      service_lower: service.toLowerCase(),
      sender_name: cfg.SENDER_NAME,
      sender_title: cfg.SENDER_TITLE,
      org_name: cfg.ORG_NAME,
      org_description: cfg.ORG_DESCRIPTION,
      cta: cfg.CALL_TO_ACTION,
      signature: cfg.SIGNATURE,
      personalization_line: Outreach.personalizationLine(r),
      ai_angle: Util.str(r.aiAngle),
      original_subject: Util.str(r.emailSubject),
    };
  },

  /** @return {{text: string, missing: string[]}} */
  render: function (template, vars) {
    const missing = [];
    let text = Util.str(template).replace(/\{\{\s*([A-Za-z_]+)\s*(?:\|([^}]*))?\}\}/g, function (token, name, fallback) {
      const key = name.toLowerCase();
      // Values are NOT trimmed: phrases such as location_phrase (" in Austin") rely on leading spaces.
      const known = Object.prototype.hasOwnProperty.call(vars, key);
      const v = known ? (vars[key] === null || vars[key] === undefined ? '' : String(vars[key])) : null;
      if (v !== null && v.trim()) return v;
      if (fallback !== undefined) return fallback.trim();
      if (v !== null && OPTIONAL_TEMPLATE_VARS.indexOf(key) !== -1) return '';
      missing.push(key);
      return token;
    });
    text = text.replace(/[ \t]+\n/g, '\n').replace(/[ \t]{2,}/g, ' ').replace(/ +([.,!?])/g, '$1')
      .replace(/\n{3,}/g, '\n\n').trim();
    return { text: text, missing: Util.uniq(missing) };
  },

  /** Picks the best active template for a stage, preferring a service-specific one. */
  selectTemplate: function (templates, stage, service) {
    const active = templates.filter(function (t) {
      return t.active && Util.str(t.stage).toLowerCase() === stage && Util.str(t.subject) && Util.str(t.body);
    });
    const svc = Util.str(service).toLowerCase();
    return active.filter(function (t) { return Util.str(t.service).toLowerCase() === svc && svc; })[0] ||
      active.filter(function (t) { return !Util.str(t.service); })[0] || null;
  },

  /**
   * Blocking checks on the CURRENT copy (no config needed). Used at approval and again at
   * draft time, so stale stored issue flags or later hand edits can never slip through.
   */
  blockingIssues: function (subject, body) {
    const s = Util.str(subject), b = Util.str(body);
    const issues = [];
    if (!s) issues.push(Issues.make('EMPTY_SUBJECT', 'Subject is empty'));
    if (!b) issues.push(Issues.make('EMPTY_BODY', 'Body is empty'));
    const unresolved = Util.uniq(((s + b).match(/\{\{\s*([A-Za-z_]+)/g) || []).map(function (t) { return t.replace(/[{\s]/g, ''); }));
    if (unresolved.length) issues.push(Issues.make('UNRESOLVED_PLACEHOLDER', 'Missing value for ' + unresolved.join(', ')));
    if (/\[[^\]\n]{2,40}\]/.test(s + '\n' + b)) issues.push(Issues.make('BRACKET_PLACEHOLDER', 'Contains a bracket placeholder such as [Name]'));
    return issues;
  },

  /** Quality checks. Returns issue objects; codes in BLOCKING_OUTREACH_ISSUES block approval. */
  lint: function (subject, body, cfg, missing) {
    const issues = [];
    if (!Util.str(subject)) issues.push(Issues.make('EMPTY_SUBJECT', 'Subject is empty'));
    if (!Util.str(body)) issues.push(Issues.make('EMPTY_BODY', 'Body is empty'));
    const unresolved = Util.uniq((missing || []).concat(((subject + body).match(/\{\{\s*([A-Za-z_]+)/g) || [])
      .map(function (t) { return t.replace(/[{\s]/g, ''); })));
    if (unresolved.length) issues.push(Issues.make('UNRESOLVED_PLACEHOLDER', 'Missing value for ' + unresolved.join(', ')));
    if (/\[[^\]\n]{2,40}\]/.test(subject + '\n' + body)) issues.push(Issues.make('BRACKET_PLACEHOLDER', 'Contains a bracket placeholder such as [Name]'));
    const found = cfg.BANNED_PHRASES.filter(function (p) { return Util.containsPhrase(subject + '\n' + body, p); });
    if (found.length) issues.push(Issues.make('BANNED_PHRASE', 'Generic phrasing: "' + found.join('", "') + '"'));
    const words = Util.wordCount(body.replace(Util.str(cfg.SIGNATURE), ''));
    if (words > cfg.EMAIL_MAX_WORDS) issues.push(Issues.make('TOO_LONG', words + ' words (limit ' + cfg.EMAIL_MAX_WORDS + ')'));
    if (Util.str(subject).length > 70) issues.push(Issues.make('SUBJECT_TOO_LONG', 'Subject is ' + Util.str(subject).length + ' characters'));
    if ((body.match(/!/g) || []).length > 1) issues.push(Issues.make('EXCLAMATIONS', 'More than one exclamation mark'));
    return issues;
  },

  composeTemplate_: function (r, cfg, templates, stage) {
    const vars = Outreach.buildVariables(r, cfg);
    const tpl = Outreach.selectTemplate(templates, stage, vars.service);
    if (!tpl) {
      return { mode: OUTREACH_MODE.TEMPLATE, templateId: '', subject: '', body: '',
        issues: [Issues.make('NO_TEMPLATE', 'No active "' + stage + '" template on the Templates sheet')] };
    }
    const s = Outreach.render(tpl.subject, vars);
    const b = Outreach.render(tpl.body, vars);
    return { mode: OUTREACH_MODE.TEMPLATE, templateId: tpl.templateId, subject: s.text, body: b.text,
      issues: Outreach.lint(s.text, b.text, cfg, s.missing.concat(b.missing)) };
  },

  composeAi_: function (r, cfg) {
    const vars = Outreach.buildVariables(r, cfg);
    const bodyTpl = /\{\{\s*signature\s*\}\}/.test(r.aiBody) ? r.aiBody : Util.str(r.aiBody) + '\n\n{{signature}}';
    const s = Outreach.render(r.aiSubject, vars);
    const b = Outreach.render(bodyTpl, vars);
    const issues = Outreach.lint(s.text, b.text, cfg, s.missing.concat(b.missing));
    Issues.parse(r.aiFlags).forEach(function (f) {
      if (['UNSUPPORTED_CLAIM', 'LOW_CONFIDENCE', 'CONTAINS_CONTACT_INFO'].indexOf(f.code) !== -1) issues.push(f);
    });
    return { mode: OUTREACH_MODE.AI, templateId: 'AI', subject: s.text, body: b.text, issues: issues };
  },

  /**
   * Composes the first-touch email for a record according to OUTREACH_MODE.
   * @return {{mode, templateId, subject, body, issues, skipReason?}}
   */
  compose: function (r, cfg, templates) {
    const mode = Util.str(cfg.OUTREACH_MODE).toLowerCase();
    const hasAi = !Util.isBlank(r.aiBody) && !Util.isBlank(r.aiSubject);
    if (mode === OUTREACH_MODE.AI) {
      if (!hasAi) return { skipReason: 'OUTREACH_MODE is "ai" and this prospect has no AI draft yet.' };
      return Outreach.composeAi_(r, cfg);
    }
    if (mode === OUTREACH_MODE.AUTO && hasAi) {
      if (AiEnrichment.isReliable(r)) return Outreach.composeAi_(r, cfg);
      const res = Outreach.composeTemplate_(r, cfg, templates, DRAFT_STAGE.INITIAL);
      const why = Issues.parse(r.aiFlags).filter(function (f) { return AI_RELIABILITY_FLAGS.indexOf(f.code) !== -1; })
        .map(function (f) { return f.code; });
      res.issues.push(Issues.make('AI_FALLBACK', 'Template used because the AI draft was flagged (' + why.join(', ') + ')'));
      return res;
    }
    return Outreach.composeTemplate_(r, cfg, templates, DRAFT_STAGE.INITIAL);
  },

  /** Composes a follow-up email for stage follow_up_n. Template-only by design. */
  composeFollowUp: function (r, cfg, templates, stage) {
    return Outreach.composeTemplate_(r, cfg, templates, stage);
  },

  /** True when the stored copy is exactly what the template would produce now (i.e. not hand-edited). */
  isUntouchedTemplateCopy: function (r, cfg, templates) {
    if (r.outreachMode !== OUTREACH_MODE.TEMPLATE) return false;
    const fresh = Outreach.composeTemplate_(r, cfg, templates, DRAFT_STAGE.INITIAL);
    return fresh.subject === Util.str(r.emailSubject) && fresh.body === Util.str(r.emailBody);
  },

  /** Should "Generate Outreach" (without explicit regenerate) process this record? */
  needsOutreach: function (r, cfg, templates) {
    if ([STATUS.QUALIFIED, STATUS.ENRICHED].indexOf(r.status) === -1) return false;
    if (Util.isBlank(r.emailBody)) return true;
    // Upgrade untouched template copy to AI copy once a reliable AI result arrives.
    return Util.str(cfg.OUTREACH_MODE).toLowerCase() !== OUTREACH_MODE.TEMPLATE && r.status === STATUS.ENRICHED &&
      AiEnrichment.isReliable(r) && Outreach.isUntouchedTemplateCopy(r, cfg, templates);
  },
};

const TemplateRepo = {
  load: function (ss) {
    const sheet = ss.getSheetByName(SHEETS.TEMPLATES);
    if (!sheet) throw new UserError('Templates sheet not found. Run Initialize Workspace.');
    return Table.open(sheet, TEMPLATE_SCHEMA).records()
      .filter(function (t) { return Util.str(t.templateId); })
      .map(function (t) {
        return { templateId: Util.str(t.templateId), stage: Util.str(t.stage).toLowerCase(), service: Util.str(t.service),
          active: t.active === true || /^(true|yes|y|1)$/i.test(Util.str(t.active)), subject: Util.str(t.subject), body: Util.str(t.body) };
      });
  },
};

/**
 * Orchestrator. Without rows: fills outreach for eligible prospects that have none.
 * With rows: regenerates for those rows (Qualified/Enriched only; never Approved or later).
 */
function generateOutreach_(ss, opts) {
  const options = opts || {};
  return withDocumentLock_(function () {
    const cfg = ConfigService.load(ss);
    const templates = TemplateRepo.load(ss);
    const run = Runs.start(options.rows ? 'outreach-regenerate' : 'outreach');
    const now = Clock.now();
    const pipeline = Table.open(ss.getSheetByName(SHEETS.PIPELINE), PIPELINE_SCHEMA);
    const records = pipeline.records().filter(function (r) { return r.prospectId; });
    const targets = options.rows
      ? records.filter(function (r) { return options.rows.indexOf(r._row) !== -1; })
      : records.filter(function (r) { return Outreach.needsOutreach(r, cfg, templates); });
    const tally = { ai: 0, template: 0, blocked: 0 };
    targets.forEach(function (r) {
      run.count('processed');
      if ([STATUS.QUALIFIED, STATUS.ENRICHED].indexOf(r.status) === -1) {
        run.count('skipped');
        run.warn('Outreach', 'Not regenerated: status is "' + r.status + '" (only Qualified or Enriched). Move an Approved prospect back first.', r.prospectId);
        return;
      }
      const c = Outreach.compose(r, cfg, templates);
      if (c.skipReason) { run.count('skipped'); run.info('Outreach', c.skipReason, r.prospectId); return; }
      pipeline.update(r, {
        outreachMode: c.mode, templateId: c.templateId, emailSubject: c.subject, emailBody: c.body,
        outreachIssues: Issues.format(c.issues), outreachGeneratedAt: now, updatedAt: now,
      });
      tally[c.mode]++;
      run.count('succeeded');
      if (Issues.hasAny(r.outreachIssues, BLOCKING_OUTREACH_ISSUES)) {
        tally.blocked++;
        run.warn('Outreach', 'Generated with blocking issues: ' + r.outreachIssues, r.prospectId);
      } else {
        run.info('Outreach', 'Generated (' + c.mode + (c.templateId && c.templateId !== 'AI' ? ', ' + c.templateId : '') + ')' +
          (r.outreachIssues ? ' - review: ' + r.outreachIssues : ''), r.prospectId);
      }
    });
    pipeline.commit();
    const text = tally.ai + ' AI-assisted, ' + tally.template + ' template-based' + (tally.blocked ? ', ' + tally.blocked + ' need fixes before approval' : '') + '.';
    return run.finish(ss, targets.length ? null : 'Nothing to do', targets.length ? text : 'No prospects need outreach.');
  });
}
