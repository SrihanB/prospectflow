/**
 * Config.gs
 * Configuration-driven behaviour. Every tunable lives on the Config sheet as a
 * Section | Setting | Value | Description row. Defaults below are written on first
 * initialization; user edits are never overwritten.
 *
 * Types: string | text | bool | int | number | list | map
 *   list -> comma or newline separated values
 *   map  -> "key => value; key => value" (keys matched case-insensitively)
 */

function defaultConfigDefinitions_() {
  return [
    // ---- Safety ----
    { section: 'Safety', key: 'DRY_RUN', type: 'bool', value: 'TRUE',
      description: 'TRUE = drafts are only previewed and logged. Set to FALSE to create real Gmail drafts (you will still be asked to confirm). Emails are NEVER sent automatically.' },
    { section: 'Safety', key: 'ALLOW_LIVE_DRAFTS_FOR_SYNTHETIC', type: 'bool', value: 'FALSE',
      description: 'Live drafts are refused for rows whose Data Origin is Synthetic unless this is TRUE (useful only for recording a demo; reserved .example addresses cannot receive mail).' },
    { section: 'Safety', key: 'DRAFT_BATCH_LIMIT', type: 'int', value: '25',
      description: 'Maximum Gmail drafts created per run. Keeps runs well inside Apps Script time and Gmail quotas.' },
    { section: 'Safety', key: 'MAX_RUNTIME_SECONDS', type: 'int', value: '270',
      description: 'Long runs stop cleanly after this many seconds (Apps Script hard limit is 360). Re-run to continue: completed work is not repeated, and a Gmail draft that was in flight is held for you to check.' },

    // ---- Sender identity ----
    { section: 'Sender', key: 'SENDER_NAME', type: 'string', value: 'Alex Rivera',
      description: 'Your name as it should appear in emails.' },
    { section: 'Sender', key: 'SENDER_TITLE', type: 'string', value: 'Partner',
      description: 'Your title.' },
    { section: 'Sender', key: 'ORG_NAME', type: 'string', value: 'Northline Studio',
      description: 'Your organization (fictional default for the public demo).' },
    { section: 'Sender', key: 'ORG_DESCRIPTION', type: 'text',
      value: 'a small consulting team that helps early-stage startups with marketing and web development',
      description: 'One phrase describing what you do. Used as {{org_description}}.' },
    { section: 'Sender', key: 'SERVICES', type: 'list',
      value: 'Web Development, Marketing Strategy, Content Marketing, Conversion Optimization',
      description: 'Consulting services you offer. The AI may only recommend services from this list.' },
    { section: 'Sender', key: 'DEFAULT_SERVICE', type: 'string', value: 'Marketing Strategy',
      description: 'Used when no service rule matches.' },
    { section: 'Sender', key: 'CALL_TO_ACTION', type: 'text',
      value: 'Would a 20-minute call next week be useful?',
      description: 'Used as {{cta}}.' },
    { section: 'Sender', key: 'TONE', type: 'string', value: 'plain-spoken, specific, warm but not salesy',
      description: 'Tone guidance passed to the AI prompt.' },
    { section: 'Sender', key: 'SIGNATURE', type: 'text', value: 'Alex Rivera\nPartner, Northline Studio',
      description: 'Used as {{signature}}. Line breaks are kept.' },
    { section: 'Sender', key: 'GREETING_FALLBACK', type: 'string', value: 'there',
      description: 'Used for {{first_name}} when the contact name is unknown ("Hi there").' },

    // ---- Ideal customer profile ----
    { section: 'ICP', key: 'TARGET_LOCATIONS', type: 'list',
      value: 'New York, Boston, Austin, San Francisco, Toronto, Remote',
      description: 'A prospect matches if its HQ location contains any of these.' },
    { section: 'ICP', key: 'TARGET_INDUSTRIES', type: 'list',
      value: 'SaaS, Software, Fintech, E-commerce, Consumer, Health Tech, EdTech, Marketplace',
      description: 'Industries you want to work with.' },
    { section: 'ICP', key: 'EXCLUDED_INDUSTRIES', type: 'list',
      value: 'Government, Defense, Tobacco, Gambling, Marketing Agency, Consulting',
      description: 'Hard exclusion: any match disqualifies the prospect.' },
    { section: 'ICP', key: 'MIN_EMPLOYEES', type: 'int', value: '5', description: 'Smallest company size you target.' },
    { section: 'ICP', key: 'MAX_EMPLOYEES', type: 'int', value: '200', description: 'Largest company size you target.' },
    { section: 'ICP', key: 'EXCLUDE_ABOVE_EMPLOYEES', type: 'int', value: '1000',
      description: 'Hard exclusion above this size. Leave blank to disable.' },
    { section: 'ICP', key: 'TARGET_FUNDING_STAGES', type: 'list', value: 'Pre-Seed, Seed, Series A',
      description: 'Funding stages that score points.' },
    { section: 'ICP', key: 'TARGET_TITLES', type: 'list',
      value: 'Founder, Co-Founder, CEO, COO, CMO, CTO, Head of Marketing, Head of Growth, VP Marketing, VP Growth',
      description: 'Decision-maker title keywords.' },
    { section: 'ICP', key: 'EXCLUSION_KEYWORDS', type: 'list', value: 'agency, acquired, stealth, defunct',
      description: 'Hard exclusion if found in company name or description.' },
    { section: 'ICP', key: 'EXCLUDED_EMAIL_DOMAINS', type: 'list', value: '',
      description: 'Never contact these domains (existing clients, competitors, do-not-contact list).' },
    { section: 'ICP', key: 'PERSONAL_EMAIL_DOMAINS', type: 'list',
      value: 'gmail.com, yahoo.com, hotmail.com, outlook.com, icloud.com, aol.com, proton.me, protonmail.com',
      description: 'Flagged for review: outreach should go to business addresses.' },
    { section: 'ICP', key: 'ALLOW_MULTIPLE_CONTACTS_PER_COMPANY', type: 'bool', value: 'FALSE',
      description: 'FALSE = a second contact at a company already in the pipeline is held for review.' },

    // ---- Scoring ----
    { section: 'Scoring', key: 'WEIGHT_LOCATION', type: 'number', value: '20', description: 'Points for a location match.' },
    { section: 'Scoring', key: 'WEIGHT_SIZE', type: 'number', value: '20', description: 'Points for employee count in range.' },
    { section: 'Scoring', key: 'WEIGHT_INDUSTRY', type: 'number', value: '25', description: 'Points for a target industry.' },
    { section: 'Scoring', key: 'WEIGHT_FUNDING', type: 'number', value: '15', description: 'Points for a target funding stage.' },
    { section: 'Scoring', key: 'WEIGHT_TITLE', type: 'number', value: '20', description: 'Points for a decision-maker title.' },
    { section: 'Scoring', key: 'QUALIFY_THRESHOLD', type: 'number', value: '65',
      description: 'Score (0-100, normalized) at or above which a clean record is Qualified.' },
    { section: 'Scoring', key: 'REVIEW_THRESHOLD', type: 'number', value: '40',
      description: 'Scores between this and QUALIFY_THRESHOLD go to Needs Review; below are Disqualified.' },
    { section: 'Scoring', key: 'SERVICE_RULES', type: 'map',
      value: 'E-commerce => Conversion Optimization; Consumer => Content Marketing; Marketplace => Conversion Optimization; Fintech => Web Development; Health Tech => Web Development; SaaS => Marketing Strategy',
      description: 'Industry keyword => suggested service. First match wins.' },

    // ---- AI enrichment ----
    { section: 'AI', key: 'AI_BATCH_SIZE', type: 'int', value: '10',
      description: 'Prospects per AI prompt. 5-15 keeps responses complete and easy to verify.' },
    { section: 'AI', key: 'AI_MIN_CONFIDENCE', type: 'string', value: 'medium',
      description: 'low | medium | high. Results below this are flagged and (in auto mode) the template is used instead.' },
    { section: 'AI', key: 'AI_EXTRA_INSTRUCTIONS', type: 'text', value: '',
      description: 'Optional extra guidance appended to the prompt.' },

    // ---- Outreach ----
    { section: 'Outreach', key: 'OUTREACH_MODE', type: 'string', value: 'auto',
      description: 'auto (AI copy when reliable, else template) | template | ai' },
    { section: 'Outreach', key: 'EMAIL_MAX_WORDS', type: 'int', value: '150', description: 'Emails longer than this are flagged.' },
    { section: 'Outreach', key: 'BANNED_PHRASES', type: 'list',
      value: 'I hope this email finds you well, I hope this finds you well, revolutionize, game-changer, game changer, synergy, cutting-edge, best-in-class, leverage our, touch base, circle back, just checking in, unlock your potential, in today\'s fast-paced',
      description: 'Phrases that make outreach sound generic or AI-written. Flagged, not auto-removed.' },
    { section: 'Outreach', key: 'FOLLOW_UP_INTERVAL_DAYS', type: 'list', value: '4, 7',
      description: 'Days to wait after each sent email before a follow-up is due. "4, 7" = two follow-ups.' },

    // ---- Data ----
    { section: 'Data', key: 'DEFAULT_SOURCE', type: 'string', value: 'Apollo export (manual)',
      description: 'Source value when the import has no Source column.' },
    { section: 'Data', key: 'DEFAULT_DATA_ORIGIN', type: 'string', value: 'Real',
      description: 'Real | Synthetic. Used when the import has no Data Origin column.' },
    { section: 'Data', key: 'PROSPECT_SOURCE', type: 'string', value: 'sheet_paste',
      description: 'Prospect source adapter. v1 ships sheet_paste; apollo_api is a documented extension point.' },
    { section: 'Data', key: 'ENRICHMENT_PROVIDER', type: 'string', value: 'manual_copy_paste',
      description: 'AI enrichment adapter. v1 ships manual_copy_paste; llm_api is a documented extension point.' },
  ];
}

const ConfigService = {
  /** Parses one raw cell value according to its declared type. */
  parseValue: function (type, raw) {
    const s = (raw instanceof Date) ? raw.toISOString() : (raw === null || raw === undefined ? '' : String(raw));
    switch (type) {
      // Strict: anything that is not clearly true/false is null and fails validation, so a
      // typo or blank in a safety switch (e.g. DRY_RUN) can never silently mean FALSE.
      case 'bool':
        if (/^(true|yes|y|1|on)$/i.test(s.trim())) return true;
        if (/^(false|no|n|0|off)$/i.test(s.trim())) return false;
        return null;
      case 'int': return s.trim() === '' ? null : Util.toInt(s, null);
      case 'number': { if (s.trim() === '') return null; const n = Number(s); return isNaN(n) ? null : n; }
      case 'list': return Util.splitList(s);
      case 'map': {
        const out = [];
        s.split(/[;\n]/).forEach(function (pair) {
          const parts = pair.split('=>');
          if (parts.length === 2 && parts[0].trim() && parts[1].trim()) {
            out.push({ key: parts[0].trim(), value: parts[1].trim() });
          }
        });
        return out;
      }
      case 'text': return s.replace(/\\n/g, '\n');
      default: return s.trim();
    }
  },

  /** Builds a config object from {KEY: rawValue}. Unknown keys are ignored; missing keys use defaults. */
  fromRawValues: function (rawByKey) {
    const cfg = {};
    defaultConfigDefinitions_().forEach(function (def) {
      const has = rawByKey && Object.prototype.hasOwnProperty.call(rawByKey, def.key);
      cfg[def.key] = ConfigService.parseValue(def.type, has ? rawByKey[def.key] : def.value);
    });
    return cfg;
  },

  defaults: function () { return ConfigService.fromRawValues({}); },

  /** Returns a list of human-readable problems. An empty list means the config is usable. */
  validate: function (cfg) {
    const errors = [];
    defaultConfigDefinitions_().filter(function (d) { return d.type === 'bool'; }).forEach(function (d) {
      if (cfg[d.key] !== true && cfg[d.key] !== false) errors.push(d.key + ' must be TRUE or FALSE.');
    });
    const num = function (k) { return typeof cfg[k] === 'number' && isFinite(cfg[k]); };
    ['WEIGHT_LOCATION', 'WEIGHT_SIZE', 'WEIGHT_INDUSTRY', 'WEIGHT_FUNDING', 'WEIGHT_TITLE'].forEach(function (k) {
      if (!num(k) || cfg[k] < 0) errors.push(k + ' must be a number >= 0.');
    });
    const totalWeight = ['WEIGHT_LOCATION', 'WEIGHT_SIZE', 'WEIGHT_INDUSTRY', 'WEIGHT_FUNDING', 'WEIGHT_TITLE']
      .reduce(function (a, k) { return a + (cfg[k] || 0); }, 0);
    if (totalWeight <= 0) errors.push('At least one scoring weight must be greater than 0.');
    if (!num('QUALIFY_THRESHOLD') || cfg.QUALIFY_THRESHOLD < 0 || cfg.QUALIFY_THRESHOLD > 100) errors.push('QUALIFY_THRESHOLD must be 0-100.');
    if (!num('REVIEW_THRESHOLD') || cfg.REVIEW_THRESHOLD < 0 || cfg.REVIEW_THRESHOLD > 100) errors.push('REVIEW_THRESHOLD must be 0-100.');
    if (num('QUALIFY_THRESHOLD') && num('REVIEW_THRESHOLD') && cfg.REVIEW_THRESHOLD > cfg.QUALIFY_THRESHOLD) {
      errors.push('REVIEW_THRESHOLD cannot be higher than QUALIFY_THRESHOLD.');
    }
    if (cfg.MIN_EMPLOYEES !== null && cfg.MAX_EMPLOYEES !== null && cfg.MIN_EMPLOYEES > cfg.MAX_EMPLOYEES) {
      errors.push('MIN_EMPLOYEES cannot exceed MAX_EMPLOYEES.');
    }
    if (!(cfg.AI_BATCH_SIZE >= 1 && cfg.AI_BATCH_SIZE <= 50)) errors.push('AI_BATCH_SIZE must be between 1 and 50.');
    if (!(cfg.MAX_RUNTIME_SECONDS >= 1 && cfg.MAX_RUNTIME_SECONDS <= 330)) errors.push('MAX_RUNTIME_SECONDS must be between 1 and 330 (Apps Script stops scripts at 360).');
    if (!(cfg.DRAFT_BATCH_LIMIT >= 1 && cfg.DRAFT_BATCH_LIMIT <= 100)) errors.push('DRAFT_BATCH_LIMIT must be between 1 and 100.');
    if (['low', 'medium', 'high'].indexOf(Util.str(cfg.AI_MIN_CONFIDENCE).toLowerCase()) === -1) {
      errors.push('AI_MIN_CONFIDENCE must be low, medium or high.');
    }
    if (['auto', 'template', 'ai'].indexOf(Util.str(cfg.OUTREACH_MODE).toLowerCase()) === -1) {
      errors.push('OUTREACH_MODE must be auto, template or ai.');
    }
    const intervals = ConfigService.followUpIntervals(cfg);
    if (intervals === null) errors.push('FOLLOW_UP_INTERVAL_DAYS must be positive whole numbers, e.g. "4, 7". If the cell shows a date, Sheets converted it: select the cell, choose Format > Number > Plain text, and type 4, 7 again.');
    if (cfg.SERVICES.length === 0) errors.push('SERVICES must list at least one service.');
    if ([DATA_ORIGIN.REAL, DATA_ORIGIN.SYNTHETIC].indexOf(Util.normalizeOrigin(cfg.DEFAULT_DATA_ORIGIN)) === -1) {
      errors.push('DEFAULT_DATA_ORIGIN must be Real or Synthetic.');
    }
    return errors;
  },

  /** [4, 7] from "4, 7"; null when invalid. */
  followUpIntervals: function (cfg) {
    const list = cfg.FOLLOW_UP_INTERVAL_DAYS || [];
    const out = [];
    for (let i = 0; i < list.length; i++) {
      const n = Number(list[i]);
      if (!isFinite(n) || n <= 0 || Math.floor(n) !== n) return null;
      out.push(n);
    }
    return out;
  },

  // ---------- Sheet-backed loading ----------

  /** Reads the Config sheet. Throws a UserError listing every invalid setting. */
  load: function (ss) {
    const sheet = (ss || SpreadsheetApp.getActiveSpreadsheet()).getSheetByName(SHEETS.CONFIG);
    const raw = {};
    if (sheet && sheet.getLastRow() > 1) {
      const table = Table.open(sheet, CONFIG_SCHEMA);
      table.records().forEach(function (r) {
        const key = Util.str(r.key);
        if (key) raw[key] = r.value;
      });
    }
    const cfg = ConfigService.fromRawValues(raw);
    const errors = ConfigService.validate(cfg);
    if (errors.length) {
      throw new UserError('Please fix the Config sheet:\n- ' + errors.join('\n- '));
    }
    return cfg;
  },

  /** Updates a single setting on the Config sheet (used by demo setup). */
  setValue: function (ss, key, value) {
    const sheet = ss.getSheetByName(SHEETS.CONFIG);
    if (!sheet) throw new UserError('Config sheet not found. Run "Initialize Workspace" first.');
    const table = Table.open(sheet, CONFIG_SCHEMA);
    const rec = table.records().filter(function (r) { return Util.str(r.key) === key; })[0];
    if (!rec) throw new UserError('Unknown setting ' + key);
    table.update(rec, { value: value });
    table.commit();
  },
};
