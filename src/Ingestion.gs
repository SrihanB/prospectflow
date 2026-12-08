/**
 * Ingestion.gs
 * Import -> normalize -> validate -> de-duplicate -> assign IDs.
 *
 * The pure core (Ingestion.process) takes raw source items plus the existing pipeline and
 * returns decisions. It has no side effects, which makes it easy to test and guarantees
 * idempotency: running it twice over the same data yields "Duplicate" the second time.
 *
 * Write ordering (importProspects): pipeline rows are committed BEFORE source rows are
 * marked processed. If the script dies in between, the next run re-reads those source rows,
 * finds them already in the pipeline and marks them Duplicate - no double import.
 */

const Ingestion = {
  /** Normalizes one raw item into a candidate prospect with issue codes. */
  normalize: function (fields, cfg, now) {
    const issues = [];
    const fatal = [];
    const c = {};

    c.companyName = Util.str(fields.companyName);
    if (!c.companyName || c.companyName.length < 2 || !/[a-z]/i.test(c.companyName)) {
      fatal.push(Issues.make('MISSING_COMPANY', 'Company name is missing or invalid'));
    }

    c.website = Util.str(fields.website);
    c.domain = Util.normalizeDomain(c.website);
    if (!c.website) issues.push(Issues.make('MISSING_WEBSITE', 'No website'));
    else if (!c.domain) issues.push(Issues.make('INVALID_WEBSITE', 'Website "' + Util.truncate(c.website, 40) + '" is not a valid URL'));

    c.industry = Util.str(fields.industry);
    if (!c.industry) issues.push(Issues.make('MISSING_INDUSTRY', 'No industry'));

    c.description = Util.str(fields.description);
    if (!c.description) issues.push(Issues.make('MISSING_DESCRIPTION', 'No company description'));

    c.location = Util.str(fields.location) ||
      [fields.city, fields.state, fields.country].map(Util.str).filter(Boolean).join(', ');
    if (!c.location) issues.push(Issues.make('MISSING_LOCATION', 'No HQ location'));

    const rawCount = fields.employeeCount;
    const parsed = Util.parseEmployeeCount(rawCount);
    if (Util.isBlank(rawCount)) {
      c.employeeCount = '';
      issues.push(Issues.make('MISSING_EMPLOYEE_COUNT', 'No employee count'));
    } else if (rawCount instanceof Date) {
      c.employeeCount = '';
      issues.push(Issues.make('INVALID_EMPLOYEE_COUNT', 'Employee count was converted to a date by Sheets (e.g. "11-50"). Format the column as Plain text before pasting'));
    } else if (!parsed) {
      c.employeeCount = Util.str(rawCount);
      issues.push(Issues.make('INVALID_EMPLOYEE_COUNT', 'Employee count "' + Util.truncate(rawCount, 20) + '" is not a number or range'));
    } else {
      c.employeeCount = parsed.min === parsed.max ? parsed.min : parsed.display;
    }

    c.fundingStage = Util.str(fields.fundingStage);

    c.contactName = Util.str(fields.contactName) ||
      [fields.firstName, fields.lastName].map(Util.str).filter(Boolean).join(' ');
    c.firstName = Util.str(fields.firstName) || Util.firstNameOf(c.contactName);
    if (!c.contactName) issues.push(Issues.make('MISSING_CONTACT_NAME', 'No contact name'));

    c.contactTitle = Util.str(fields.contactTitle);
    if (!c.contactTitle) issues.push(Issues.make('MISSING_TITLE', 'No contact title'));

    c.contactEmail = Util.str(fields.contactEmail).toLowerCase().replace(/^mailto:/, '');
    if (!c.contactEmail) {
      issues.push(Issues.make('MISSING_EMAIL', 'No contact email'));
    } else if (!Util.isValidEmail(c.contactEmail)) {
      issues.push(Issues.make('INVALID_EMAIL', 'Email "' + Util.truncate(c.contactEmail, 40) + '" is not valid'));
    } else {
      const d = Util.emailDomain(c.contactEmail);
      if (Util.domainInList(d, cfg.EXCLUDED_EMAIL_DOMAINS)) {
        issues.push(Issues.make('EXCLUDED_EMAIL_DOMAIN', 'Email domain ' + d + ' is on the excluded list'));
      } else if (Util.domainInList(d, cfg.PERSONAL_EMAIL_DOMAINS)) {
        issues.push(Issues.make('PERSONAL_EMAIL', 'Personal email address (' + d + ')'));
      }
    }

    const origin = Util.normalizeOrigin(fields.dataOrigin);
    if (origin === null) {
      fatal.push(Issues.make('INVALID_DATA_ORIGIN', 'Data Origin "' + Util.truncate(fields.dataOrigin, 20) + '" must be Real or Synthetic (or blank for the default)'));
    }
    c.dataOrigin = origin || Util.normalizeOrigin(cfg.DEFAULT_DATA_ORIGIN) || DATA_ORIGIN.REAL;
    c.source = Util.str(fields.source) || cfg.DEFAULT_SOURCE;
    c.dateImported = Util.toDate(fields.dateImported) || now;

    c.issues = issues;
    c.fatal = fatal;
    return c;
  },

  /** Company identity: website domain, else business email domain; plus normalized name. */
  companyKeys: function (c, cfg) {
    let domain = c.domain;
    if (!domain && Util.isValidEmail(c.contactEmail)) {
      const ed = Util.emailDomain(c.contactEmail);
      if (!Util.domainInList(ed, cfg.PERSONAL_EMAIL_DOMAINS)) domain = ed;
    }
    return { domain: domain || '', name: Util.normalizeCompanyName(c.companyName) };
  },

  formatCompanyKey: function (keys) {
    return (keys.domain ? 'd:' + keys.domain : '') + '|' + (keys.name ? 'n:' + keys.name : '');
  },

  parseCompanyKey: function (s) {
    const out = { domain: '', name: '' };
    Util.str(s).split('|').forEach(function (p) {
      if (p.indexOf('d:') === 0) out.domain = p.slice(2);
      if (p.indexOf('n:') === 0) out.name = p.slice(2);
    });
    return out;
  },

  /** Contact identity: email when valid, else name@company. '' when there is no contact at all. */
  contactKey: function (c, keys) {
    if (Util.isValidEmail(c.contactEmail)) return 'e:' + c.contactEmail.toLowerCase();
    const n = Util.normalizePersonName(c.contactName);
    if (!n) return '';
    return 'p:' + n + '@' + (keys.domain || keys.name);
  },

  buildIndex: function (records) {
    const index = { byDomain: {}, byName: {}, byContact: {}, statusById: {} };
    records.forEach(function (r) { Ingestion.addToIndex(index, r); });
    return index;
  },

  addToIndex: function (index, r) {
    if (Util.isBlank(r.prospectId)) return;
    const keys = Ingestion.parseCompanyKey(r.companyKey);
    if (keys.domain && !index.byDomain[keys.domain]) index.byDomain[keys.domain] = r.prospectId;
    if (keys.name && !index.byName[keys.name]) index.byName[keys.name] = r.prospectId;
    if (r.contactKey && !index.byContact[r.contactKey]) index.byContact[r.contactKey] = r.prospectId;
    index.statusById[r.prospectId] = r.status;
  },

  nextIdNumber: function (records) {
    let max = 0;
    records.forEach(function (r) {
      const m = /^P-(\d+)$/.exec(Util.str(r.prospectId));
      if (m) max = Math.max(max, parseInt(m[1], 10));
    });
    return max + 1;
  },

  formatId: function (n) { return 'P-' + String(n).padStart(4, '0'); },

  /**
   * Pure decision function.
   * @param {Array<{ref, fields, isRepeatedHeader}>} items source items
   * @param {Array<Object>} existing existing pipeline records
   * @param {Object} cfg
   * @param {Date} now
   * @return {{decisions: Array, newRecords: Array}}
   *   decision: {item, action: 'import'|'duplicate'|'reject'|'skip', prospectId, issues: string}
   */
  process: function (items, existing, cfg, now) {
    const index = Ingestion.buildIndex(existing);
    let nextId = Ingestion.nextIdNumber(existing);
    const decisions = [];
    const newRecords = [];

    items.forEach(function (item) {
      if (item.isRepeatedHeader) {
        decisions.push({ item: item, action: 'skip', prospectId: '', issues: 'Repeated header row' });
        return;
      }
      const c = Ingestion.normalize(item.fields, cfg, now);
      if (c.fatal.length) {
        decisions.push({ item: item, action: 'reject', prospectId: '', issues: Issues.format(c.fatal.concat(c.issues)) });
        return;
      }
      const keys = Ingestion.companyKeys(c, cfg);
      const contactKey = Ingestion.contactKey(c, keys);
      const companyMatch = (keys.domain && index.byDomain[keys.domain]) || (keys.name && index.byName[keys.name]) || '';

      if (contactKey && index.byContact[contactKey]) {
        const dupId = index.byContact[contactKey];
        const st = index.statusById[dupId] || '';
        decisions.push({ item: item, action: 'duplicate', prospectId: dupId,
          issues: 'DUPLICATE_CONTACT: Same contact as ' + dupId + (st ? ' (status: ' + st + ')' : '') });
        return;
      }
      if (companyMatch && !contactKey) {
        decisions.push({ item: item, action: 'duplicate', prospectId: companyMatch,
          issues: 'DUPLICATE_COMPANY: Company already in pipeline as ' + companyMatch + ' and this row adds no new contact' });
        return;
      }
      if (companyMatch && !cfg.ALLOW_MULTIPLE_CONTACTS_PER_COMPANY) {
        c.issues.push(Issues.make('DUPLICATE_COMPANY', 'Company already in pipeline as ' + companyMatch + ' (different contact)'));
      }

      const id = Ingestion.formatId(nextId++);
      const record = {
        prospectId: id,
        status: STATUS.IMPORTED,
        companyName: c.companyName,
        website: c.website,
        industry: c.industry,
        description: c.description,
        location: c.location,
        employeeCount: c.employeeCount,
        fundingStage: c.fundingStage,
        contactName: c.contactName,
        contactTitle: c.contactTitle,
        contactEmail: c.contactEmail,
        source: c.source,
        dataOrigin: c.dataOrigin,
        dateImported: c.dateImported,
        dataIssues: Issues.format(c.issues),
        companyKey: Ingestion.formatCompanyKey(keys),
        contactKey: contactKey,
        rawRef: item.ref || '',
        touchCount: 0,
        updatedAt: now,
      };
      newRecords.push(record);
      Ingestion.addToIndex(index, record);
      decisions.push({ item: item, action: 'import', prospectId: id, issues: record.dataIssues, record: record });
    });
    return { decisions: decisions, newRecords: newRecords };
  },
};

/**
 * Orchestrator: reads pending source rows, writes new pipeline rows, marks source rows.
 * @return {Object} run summary
 */
function importProspects_(ss) {
  return withDocumentLock_(function () {
    const cfg = ConfigService.load(ss);
    const run = Runs.start('import', { maxRuntimeMs: cfg.MAX_RUNTIME_SECONDS * 1000 });
    const now = Clock.now();
    const source = getProspectSource_(cfg.PROSPECT_SOURCE);
    const pending = source.readPending(ss, cfg);
    if (pending.empty || pending.items.length === 0) {
      run.info('Ingestion', pending.empty ? 'Raw Imports is empty.' : 'No new rows to import (all rows already processed).');
      return run.finish(ss, 'Nothing to do', 'No unprocessed rows found.');
    }
    if (pending.unmappedHeaders.length) {
      run.info('Ingestion', 'Columns kept in Raw Imports but not mapped: ' + pending.unmappedHeaders.join(', '));
    }
    run.info('Ingestion', 'Column mapping', '', pending.mappedHeaders);

    const pipeline = Table.open(ss.getSheetByName(SHEETS.PIPELINE), PIPELINE_SCHEMA);
    const result = Ingestion.process(pending.items, pipeline.records(), cfg, now);

    pipeline.append(result.newRecords);
    pipeline.commit();

    const tally = { import: 0, duplicate: 0, reject: 0, skip: 0 };
    result.decisions.forEach(function (d) {
      tally[d.action]++;
      run.count('processed');
      const statusMap = { import: RAW_IMPORT_STATUS.IMPORTED, duplicate: RAW_IMPORT_STATUS.DUPLICATE,
        reject: RAW_IMPORT_STATUS.REJECTED, skip: RAW_IMPORT_STATUS.SKIPPED };
      source.markResult(d.item, { importStatus: statusMap[d.action], prospectId: d.prospectId, processedAt: now, issues: d.issues });
      if (d.action === 'import') {
        run.count('succeeded');
        if (d.issues) run.info('Ingestion', 'Imported with data issues: ' + d.issues, d.prospectId);
      } else if (d.action === 'reject') {
        run.count('failed');
        run.warn('Ingestion', 'Rejected ' + d.item.ref + ': ' + d.issues);
      } else {
        run.count('skipped');
        run.info('Ingestion', (d.action === 'duplicate' ? 'Duplicate ' : 'Skipped ') + d.item.ref + ': ' + d.issues, d.prospectId);
      }
    });
    source.commit();

    const summary = tally.import + ' imported, ' + tally.duplicate + ' duplicates, ' + tally.reject + ' rejected, ' + tally.skip + ' skipped.';
    run.info('Ingestion', summary);
    return run.finish(ss, tally.reject ? 'Completed with rejected rows' : 'Success', summary);
  });
}
