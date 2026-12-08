/**
 * Constants.gs
 * Single source of truth for sheet names, table schemas and pipeline statuses.
 *
 * Apps Script loads every .gs file into one shared global scope. To stay independent of
 * file load order, top-level code in this project only declares functions and plain
 * literal constants; nothing at the top level calls into another file.
 */

const APP = Object.freeze({
  NAME: 'ProspectFlow',
  VERSION: '1.1.0',
  MENU_TITLE: 'ProspectFlow',
});

const SHEETS = Object.freeze({
  START: 'Start Here',
  DASHBOARD: 'Dashboard',
  PIPELINE: 'Pipeline',
  RAW: 'Raw Imports',
  AI: 'AI Enrichment',
  TEMPLATES: 'Templates',
  CONFIG: 'Config',
  LOGS: 'Logs',
  RUNS: 'Run History',
  TESTS: 'Test Results',
});

/** Pipeline statuses. Values are what users see in the Status dropdown. */
const STATUS = Object.freeze({
  IMPORTED: 'Imported',
  NEEDS_REVIEW: 'Needs Review',
  QUALIFIED: 'Qualified',
  DISQUALIFIED: 'Disqualified',
  AWAITING_AI: 'Awaiting AI Enrichment',
  ENRICHED: 'Enriched',
  APPROVED: 'Approved',
  DRAFT_CREATED: 'Draft Created',
  SENT: 'Sent',
  FOLLOW_UP_DUE: 'Follow-Up Due',
  REPLIED: 'Replied',
  CONVERTED: 'Converted',
  CLOSED: 'Closed',
  ERROR: 'Error',
});

/** Display order used by the Status dropdown and the dashboard distribution table. */
const STATUS_ORDER = Object.freeze([
  'Imported', 'Needs Review', 'Qualified', 'Disqualified', 'Awaiting AI Enrichment',
  'Enriched', 'Approved', 'Draft Created', 'Sent', 'Follow-Up Due', 'Replied',
  'Converted', 'Closed', 'Error',
]);

/** Values allowed in the Data Origin column. Synthetic rows are protected from live drafts. */
const DATA_ORIGIN = Object.freeze({ REAL: 'Real', SYNTHETIC: 'Synthetic' });

/**
 * Pipeline schema: [key, header, group].
 * Tables are read and written by HEADER TEXT, so users may reorder columns safely.
 * group controls formatting / column grouping in the sheet:
 *   core   - always visible
 *   ai     - AI enrichment detail (grouped, collapsible)
 *   track  - outreach + tracking
 *   system - internal bookkeeping (grouped, collapsible)
 */
const PIPELINE_SCHEMA = Object.freeze([
  ['prospectId', 'Prospect ID', 'core'],
  ['status', 'Status', 'core'],
  ['companyName', 'Company', 'core'],
  ['ruleScore', 'Rule Score', 'core'],
  ['qualificationNotes', 'Qualification Notes', 'core'],
  ['suggestedService', 'Suggested Service', 'core'],
  ['contactName', 'Contact Name', 'core'],
  ['contactTitle', 'Contact Title', 'core'],
  ['contactEmail', 'Contact Email', 'core'],
  ['dataIssues', 'Data Issues', 'core'],
  ['website', 'Website', 'core'],
  ['industry', 'Industry', 'core'],
  ['description', 'Description', 'core'],
  ['location', 'HQ Location', 'core'],
  ['employeeCount', 'Employees', 'core'],
  ['fundingStage', 'Funding Stage', 'core'],
  ['source', 'Source', 'core'],
  ['dataOrigin', 'Data Origin', 'core'],
  ['dateImported', 'Date Imported', 'core'],

  ['aiBatchId', 'AI Batch ID', 'ai'],
  ['aiScore', 'AI Score', 'ai'],
  ['aiConfidence', 'AI Confidence', 'ai'],
  ['aiFlags', 'AI Flags', 'ai'],
  ['aiSummary', 'AI Company Summary', 'ai'],
  ['aiRationale', 'AI Rationale', 'ai'],
  ['aiOpportunity', 'AI Potential Opportunity', 'ai'],
  ['aiService', 'AI Recommended Service', 'ai'],
  ['aiAngle', 'AI Outreach Angle', 'ai'],
  ['aiVerifiedFacts', 'AI Verified Facts', 'ai'],
  ['aiInferred', 'AI Inferred Points', 'ai'],
  ['aiMissingInfo', 'AI Missing Info', 'ai'],
  ['aiSubject', 'AI Draft Subject', 'ai'],
  ['aiBody', 'AI Draft Body', 'ai'],

  ['outreachMode', 'Outreach Mode', 'track'],
  ['templateId', 'Template Used', 'track'],
  ['emailSubject', 'Email Subject', 'track'],
  ['emailBody', 'Email Body', 'track'],
  ['outreachIssues', 'Outreach Issues', 'track'],
  ['draftId', 'Gmail Draft ID', 'track'],
  ['draftStage', 'Draft Stage', 'track'],
  ['touchCount', 'Emails Sent', 'track'],
  ['nextFollowUpAt', 'Next Follow-Up', 'track'],
  ['notes', 'Notes', 'track'],

  ['qualifiedAt', 'Qualified At', 'system'],
  ['aiRequestedAt', 'AI Requested At', 'system'],
  ['enrichedAt', 'Enriched At', 'system'],
  ['outreachGeneratedAt', 'Outreach Generated At', 'system'],
  ['approvedAt', 'Approved At', 'system'],
  ['approvalFingerprint', 'Approval Fingerprint', 'system'],
  ['draftCreatedAt', 'Draft Created At', 'system'],
  ['draftMessageId', 'Gmail Message ID', 'system'],
  ['firstSentAt', 'First Sent At', 'system'],
  ['lastSentAt', 'Last Sent At', 'system'],
  ['repliedAt', 'Replied At', 'system'],
  ['convertedAt', 'Converted At', 'system'],
  ['closedAt', 'Closed At', 'system'],
  ['lastError', 'Last Error', 'system'],
  ['companyKey', 'Company Key', 'system'],
  ['contactKey', 'Contact Key', 'system'],
  ['rawRef', 'Raw Row Ref', 'system'],
  ['updatedAt', 'Last Updated', 'system'],
]);

/** Raw Imports: system columns sit on the LEFT; the user pastes the export from column E. */
const RAW_SYSTEM_SCHEMA = Object.freeze([
  ['importStatus', '_Import Status', 'system'],
  ['prospectId', '_Prospect ID', 'system'],
  ['processedAt', '_Processed At', 'system'],
  ['issues', '_Issues', 'system'],
]);
const RAW_DATA_START_COL = 5;

const RAW_IMPORT_STATUS = Object.freeze({
  IMPORTED: 'Imported',
  DUPLICATE: 'Duplicate',
  REJECTED: 'Rejected',
  SKIPPED: 'Skipped',
});

const TEMPLATE_SCHEMA = Object.freeze([
  ['templateId', 'Template ID'],
  ['stage', 'Stage'],
  ['service', 'Service (blank = any)'],
  ['active', 'Active'],
  ['subject', 'Subject'],
  ['body', 'Body'],
  ['notes', 'Notes'],
]);

const AI_BATCH_SCHEMA = Object.freeze([
  ['batchId', 'Batch ID'],
  ['status', 'Batch Status'],
  ['createdAt', 'Created At'],
  ['prospectIds', 'Prospect IDs'],
  ['requested', 'Requested'],
  ['accepted', 'Accepted'],
  ['rejected', 'Rejected'],
  ['flagged', 'Flagged'],
  ['lastImportAt', 'Last Import At'],
  ['prompt', 'Prompt (stored for audit)'],
  ['lastResponse', 'Last Response (truncated)'],
]);

const AI_BATCH_STATUS = Object.freeze({
  AWAITING: 'Awaiting Response',
  PARTIAL: 'Partially Imported',
  COMPLETE: 'Complete',
  RELEASED: 'Released',
});

const LOG_SCHEMA = Object.freeze([
  ['timestamp', 'Timestamp'],
  ['runId', 'Run ID'],
  ['level', 'Level'],
  ['module', 'Module'],
  ['action', 'Action'],
  ['prospectId', 'Prospect ID'],
  ['message', 'Message'],
  ['details', 'Details (JSON)'],
]);

const RUN_SCHEMA = Object.freeze([
  ['runId', 'Run ID'],
  ['startedAt', 'Started At'],
  ['action', 'Action'],
  ['mode', 'Mode'],
  ['durationMs', 'Duration (ms)'],
  ['processed', 'Records Processed'],
  ['succeeded', 'Succeeded'],
  ['skipped', 'Skipped'],
  ['failed', 'Failed'],
  ['outcome', 'Outcome'],
  ['summary', 'Summary'],
]);

const CONFIG_SCHEMA = Object.freeze([
  ['section', 'Section'],
  ['key', 'Setting'],
  ['value', 'Value'],
  ['description', 'Description'],
]);

const TEST_RESULT_SCHEMA = Object.freeze([
  ['suite', 'Suite'],
  ['name', 'Test'],
  ['result', 'Result'],
  ['durationMs', 'Duration (ms)'],
  ['message', 'Message'],
]);

/**
 * Written to "Gmail Draft ID" BEFORE the Gmail API call and replaced by the real ID after it.
 * If it is still present afterwards, the outcome is unknown (error, lost response or the
 * execution was killed) and the row is held for manual reconciliation instead of retried.
 */
const DRAFT_UNCERTAIN_PREFIX = 'UNCERTAIN:';

/** Draft stages. Stage n of the sequence is "follow_up_n". */
const DRAFT_STAGE = Object.freeze({ INITIAL: 'initial', FOLLOW_UP_PREFIX: 'follow_up_' });

/** Outreach generation modes. */
const OUTREACH_MODE = Object.freeze({ AUTO: 'auto', TEMPLATE: 'template', AI: 'ai' });

/** Issue codes that block a prospect from being approved / drafted. */
const BLOCKING_DATA_ISSUES = Object.freeze([
  'MISSING_EMAIL', 'INVALID_EMAIL', 'DUPLICATE_COMPANY', 'PERSONAL_EMAIL', 'EXCLUDED_EMAIL_DOMAIN',
]);
const BLOCKING_OUTREACH_ISSUES = Object.freeze([
  'UNRESOLVED_PLACEHOLDER', 'BRACKET_PLACEHOLDER', 'EMPTY_SUBJECT', 'EMPTY_BODY', 'NO_TEMPLATE',
]);
