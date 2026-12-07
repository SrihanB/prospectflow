/**
 * ProspectSource.gs
 * Prospect source adapters (the "where do leads come from" interface).
 *
 * Interface every source implements:
 *   readPending(ss, cfg) -> { items: [{ ref, fields }], unmappedHeaders: [], mappedHeaders: {} }
 *       fields uses canonical keys (see CANONICAL_FIELDS); values are raw, un-normalized.
 *   markResult(item, result)  -> records the outcome for the source row
 *   commit()                  -> persists outcomes
 *
 * v1 ships SheetPasteSource: the user pastes an authorized Apollo CSV export (or any
 * spreadsheet with similar columns) into the Raw Imports tab. Because ingestion only
 * depends on this interface, a future ApolloApiSource can call Apollo's API and return
 * the same shape without touching validation, de-duplication or qualification.
 */

const CANONICAL_FIELDS = Object.freeze([
  'companyName', 'website', 'industry', 'description', 'location', 'city', 'state', 'country',
  'employeeCount', 'fundingStage', 'contactName', 'firstName', 'lastName', 'contactTitle',
  'contactEmail', 'source', 'dateImported', 'dataOrigin',
]);

/**
 * Header aliases, highest priority first. Headers are compared after Util.slug()
 * (lowercase, alphanumerics only), so "# Employees" matches "employees".
 * The Apollo-style names reflect commonly seen export headers; edit this map if your
 * export differs - no other code needs to change.
 */
function fieldAliases_() {
  return {
    companyName: ['company', 'companyname', 'organization', 'organizationname', 'accountname', 'account', 'companynameforemails'],
    website: ['website', 'companywebsite', 'websiteurl', 'url', 'companydomain', 'domain'],
    industry: ['industry', 'companyindustry', 'sector', 'vertical'],
    description: ['companydescription', 'shortdescription', 'description', 'seodescription', 'about'],
    location: ['hqlocation', 'headquarters', 'companylocation', 'location'],
    city: ['companycity', 'hqcity', 'city'],
    state: ['companystate', 'hqstate', 'state', 'region'],
    country: ['companycountry', 'hqcountry', 'country'],
    employeeCount: ['employees', 'employeecount', 'numberofemployees', 'companysize', 'headcount', 'estimatednumofemployees'],
    fundingStage: ['fundingstage', 'latestfunding', 'latestfundingtype', 'lastfundinground', 'fundinground', 'stage'],
    contactName: ['contactname', 'fullname', 'name', 'personname'],
    firstName: ['firstname', 'givenname'],
    lastName: ['lastname', 'surname', 'familyname'],
    contactTitle: ['title', 'contacttitle', 'jobtitle', 'position'],
    contactEmail: ['email', 'contactemail', 'workemail', 'businessemail', 'emailaddress'],
    source: ['source', 'leadsource'],
    dateImported: ['dateimported', 'importdate', 'dateadded'],
    dataOrigin: ['dataorigin'],
  };
}

const HeaderMapper = {
  /**
   * Maps raw header strings to canonical fields.
   * @param {string[]} headers
   * @return {{byField: Object<string, number>, unmapped: string[]}} byField: canonical -> index in headers
   */
  map: function (headers) {
    const aliases = fieldAliases_();
    const byField = {};
    const priority = {};
    const used = {};
    headers.forEach(function (h, idx) {
      const s = Util.slug(h);
      if (!s) return;
      Object.keys(aliases).forEach(function (field) {
        const p = aliases[field].indexOf(s);
        if (p === -1) return;
        if (byField[field] === undefined || p < priority[field]) {
          byField[field] = idx;
          priority[field] = p;
        }
      });
    });
    Object.keys(byField).forEach(function (f) { used[byField[f]] = true; });
    const unmapped = headers.filter(function (h, idx) { return Util.str(h) && !used[idx]; });
    return { byField: byField, unmapped: unmapped };
  },

  /** Extracts canonical fields from one row of values using a header map. */
  extract: function (rowValues, byField) {
    const out = {};
    CANONICAL_FIELDS.forEach(function (f) {
      const idx = byField[f];
      out[f] = idx === undefined ? '' : Util.clean(rowValues[idx]);
    });
    return out;
  },
};

/** Source adapter backed by the Raw Imports sheet. */
function SheetPasteSource_() {
  this.name = 'sheet_paste';
  this.table = null;
}

SheetPasteSource_.prototype.readPending = function (ss) {
  const sheet = ss.getSheetByName(SHEETS.RAW);
  if (!sheet) throw new UserError('The "' + SHEETS.RAW + '" sheet is missing. Run Initialize Workspace first.');
  this.table = Table.open(sheet, RAW_SYSTEM_SCHEMA);
  const dataHeaders = this.table.headers.slice(RAW_DATA_START_COL - 1);
  if (!dataHeaders.some(function (h) { return Util.str(h); })) {
    return { items: [], unmappedHeaders: [], mappedHeaders: {}, empty: true };
  }
  const mapping = HeaderMapper.map(dataHeaders);
  if (mapping.byField.companyName === undefined) {
    throw new UserError('Could not find a company name column in "' + SHEETS.RAW + '". Paste your export (including its header row) starting at cell ' +
      'E1. Accepted headers include: Company, Company Name, Organization.');
  }
  const companyHeader = dataHeaders[mapping.byField.companyName];
  const items = [];
  const self = this;
  this.table.records().forEach(function (rec) {
    if (!Util.isBlank(rec.importStatus)) return; // already processed - never reprocess
    if (self.table.isBlankRow(rec, RAW_DATA_START_COL)) return;
    const values = rec._values.slice(RAW_DATA_START_COL - 1);
    const fields = HeaderMapper.extract(values, mapping.byField);
    const item = { ref: SHEETS.RAW + '!R' + rec._row, rec: rec, fields: fields };
    if (Util.str(fields.companyName) === Util.str(companyHeader)) item.isRepeatedHeader = true;
    items.push(item);
  });
  const mapped = {};
  Object.keys(mapping.byField).forEach(function (f) { mapped[f] = dataHeaders[mapping.byField[f]]; });
  return { items: items, unmappedHeaders: mapping.unmapped, mappedHeaders: mapped, empty: false };
};

SheetPasteSource_.prototype.markResult = function (item, result) {
  this.table.update(item.rec, {
    importStatus: result.importStatus,
    prospectId: result.prospectId || '',
    processedAt: result.processedAt,
    issues: result.issues || '',
  });
};

SheetPasteSource_.prototype.commit = function () { return this.table ? this.table.commit() : 0; };

/**
 * Extension point - NOT implemented in v1 (no paid API calls).
 * A future implementation would page through Apollo's people/organization search with an
 * API key held in PropertiesService (never in the sheet), map the response to
 * CANONICAL_FIELDS and track a cursor so each record is fetched once.
 * See docs/ROADMAP.md.
 */
function ApolloApiSource_() { this.name = 'apollo_api'; }
ApolloApiSource_.prototype.readPending = function () {
  throw new UserError('The apollo_api source is a documented extension point and is not implemented in v1. Set PROSPECT_SOURCE to sheet_paste.');
};
ApolloApiSource_.prototype.markResult = function () {};
ApolloApiSource_.prototype.commit = function () { return 0; };

function getProspectSource_(name) {
  switch (Util.str(name) || 'sheet_paste') {
    case 'sheet_paste': return new SheetPasteSource_();
    case 'apollo_api': return new ApolloApiSource_();
    default: throw new UserError('Unknown PROSPECT_SOURCE "' + name + '". Use sheet_paste.');
  }
}
