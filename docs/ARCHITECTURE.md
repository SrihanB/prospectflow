# Architecture

## Overview

ProspectFlow is a container-bound Apps Script project. The spreadsheet is both the database and the user interface. The code is organised in layers:

```
UI layer          Menu.gs, *.html                    menus, dialogs, alerts: no business logic
Orchestrators     importProspects_, qualifyProspects_, generateAiBatch_, importAiResults_,
                  generateOutreach_, createDrafts_, transitionRows_, refreshFollowUps_, refreshDashboard_
                  (lock -> load config -> read tables -> call pure core -> write -> log)
Pure core         Ingestion, Qualification, StatusMachine, AiEnrichment, Outreach, DraftPlanner,
                  Mime, Metrics (no Sheets/Gmail calls; unit-tested)
Adapters          ProspectSource (sheet_paste | apollo_api*), EnrichmentProvider (manual | llm_api*),
                  DraftGateway (Gmail advanced service)          * = documented extension point
Infrastructure    Table (sheet repository), Runs/Log, ConfigService, Utils, Constants
```

Each orchestrator is the same function the menu calls *and* the integration tests call. The UI layer only adds confirmation dialogs and messages.

## Modules

| Module | Responsibility |
|---|---|
| `Constants.gs` | Sheet names, table schemas, statuses: the single source of truth |
| `Utils.gs` / `Config.gs` | Normalization helpers; typed, validated configuration from the Config sheet |
| `Table.gs` / `Log.gs` | Header-based sheet repository with batched dirty-row writes; structured run logging and document lock |
| `ProspectSource.gs` / `Ingestion.gs` | Source adapter interface; import, validation, de-duplication, ID assignment |
| `Qualification.gs` / `StatusMachine.gs` | ICP scoring and decisions; explicit pipeline state machine |
| `AiEnrichment.gs` | Prompt builder, tolerant JSON parser, schema validation, unsupported-claim detection, reconciliation |
| `Outreach.gs` / `GmailDrafts.gs` | Template/AI email composition and linting; draft planning, MIME building, Gmail gateway |
| `Pipeline.gs` / `Dashboard.gs` | Manual status actions, follow-ups, `onEdit` guard; KPIs and native charts |
| `Workspace.gs` / `Menu.gs` / `*.html` | Idempotent workspace setup; menu, dialogs (UI only) |
| `DemoData.gs` / `Tests.gs` | Synthetic dataset and full demo; in-sheet test suite |

## Design decisions

- **Least-privilege permissions.** `GmailApp.createDraft` requires full mailbox access (`https://mail.google.com/`). ProspectFlow uses the built-in *Gmail advanced service* with `gmail.compose` and pins exactly three scopes in the manifest: this spreadsheet only, compose, and UI. Google describes `gmail.compose` as "manage drafts and send emails": it doesn't grant inbox reading, but it *does* allow reading, changing and deleting drafts and sending. ProspectFlow's only Gmail call is `drafts.create` (a test scans the source for send/other calls), but the scope itself doesn't enforce "drafts only". (Trade-off: replies can't be detected automatically, so they are recorded by the user.)
- **Human-in-the-loop AI without API costs.** The AI step is an adapter (`ManualCopyPasteProvider`). The dedicated contact fields (name, email) are never put in the prompt; email addresses, phone numbers and the prospect's contact name are redacted from free-text fields, and the prompt is shown for review before you paste it. Other personal details in free text can't be detected automatically. The model writes `{{first_name}}`, which is filled in locally.
- **Trust but verify AI output.** Responses go through tolerant extraction (code fences, prose), strict schema validation, batch/ID matching, and a heuristic hallucination guard that flags figures, funding talk, congratulations and "recent X" claims that do not appear in the supplied data. In `auto` mode a flagged AI draft falls back to the template.
- **Explicit state machine with an approval record.** One transition table governs code, menu actions and the Status dropdown (an `onEdit` guard reverts illegal single-cell moves). Approving stores a fingerprint of the recipient, subject and body. Drafts are only created when it matches the *current* values and the current copy passes the blocking checks, so a status pasted in bulk, or an email edited after approval, never produces a draft.
- **Idempotency, and honesty about where it ends.** Raw rows are marked once processed; duplicates are detected against the whole pipeline; AI results for already-enriched prospects are skipped; hand-edited emails are never overwritten. Gmail and Sheets can't be updated in one transaction, so before each Gmail call an `UNCERTAIN:` marker is written and flushed to the row. If the call errors, the response is lost or the execution dies, the row is **held for manual reconciliation** (check Gmail Drafts) instead of being retried. ProspectFlow never creates a second draft for the same stage on its own.
- **Confirmation bound to the plan.** Live runs carry a fingerprint of the exact plan the user confirmed. If any recipient, email, stage or count changes before the run takes the lock, nothing is created.
- **Fail closed.** Safety switches must be explicitly TRUE/FALSE (a blank or misspelled `DRY_RUN` stops every action), and live drafts require a valid *Data Origin*.
- **Apps Script limits.** One bulk read per table, writes of only the changed cells, a document lock (with a flush before release) against concurrent runs, a time budget that stops cleanly before the 6-minute limit, and capped draft batches.
- **Configuration over code.** ICP, weights, thresholds, services, sender identity, tone, banned phrases and follow-up intervals live on the *Config* sheet and are validated before any run.
- **Safe spreadsheet writes.** Only application cells that changed are written, so user formulas, extra columns and other cells edited during a run are preserved. Text that starts with `=`, `+`, `-` or `@` is written as plain text, so AI output or imported data can't inject spreadsheet formulas.

## Workflow

```mermaid
sequenceDiagram
  autonumber
  actor U as User
  participant S as Sheets (ProspectFlow)
  participant AI as Claude / ChatGPT
  participant G as Gmail
  U->>S: Paste Apollo export (Raw Imports!E1)
  U->>S: 1. Import & Validate
  S->>S: map headers, normalize, validate, dedupe, assign P-IDs
  U->>S: 2. Run Lead Qualification
  S->>S: score vs ICP -> Qualified / Needs Review / Disqualified
  U->>S: 3. Generate AI Batch Prompt
  S-->>U: prompt (contact fields excluded, free text redacted, batch B-...)
  U->>AI: paste prompt
  AI-->>U: JSON
  U->>S: 4. Import AI Results (paste JSON)
  S->>S: parse, validate schema, match batch/IDs, flag claims -> Enriched
  U->>S: 5. Generate Outreach
  S->>S: AI copy if reliable else template; fill placeholders locally; lint
  U->>S: 6. Preview, edit, 7. Approve (stores approval fingerprint)
  U->>S: 8. Create Gmail Drafts
  S->>S: write + flush UNCERTAIN marker
  S->>G: drafts.create (only if DRY_RUN=FALSE, plan confirmed, approval matches)
  S->>S: replace marker with draft ID (or hold row if outcome unknown)
  U->>G: review + send manually
  U->>S: Mark Sent / Replied / Converted
  S->>S: timestamps, follow-up dates, dashboard
```

## Pipeline state machine

```mermaid
stateDiagram-v2
  [*] --> Imported
  Imported --> Qualified: system
  Imported --> NeedsReview
  Imported --> Disqualified
  NeedsReview --> Qualified
  NeedsReview --> Disqualified
  Disqualified --> NeedsReview: manual override
  Qualified --> AwaitingAI: system (prompt generated)
  AwaitingAI --> Enriched: system (valid AI result)
  AwaitingAI --> Qualified: release
  Qualified --> Approved: needs valid email + clean copy
  Enriched --> Approved: needs valid email + clean copy
  Approved --> DraftCreated: system (draft ID saved)
  DraftCreated --> Approved: draft discarded (before first send)
  DraftCreated --> Sent: user records send
  Sent --> FollowUpDue: system (date reached)
  FollowUpDue --> DraftCreated: system (follow-up draft)
  FollowUpDue --> Sent
  Sent --> Replied
  FollowUpDue --> Replied
  Sent --> Converted
  Replied --> Converted
  Replied --> Closed
  Converted --> Closed
  Closed --> [*]
```

(`NeedsReview` = *Needs Review*, `AwaitingAI` = *Awaiting AI Enrichment*, etc. *Error* is reachable from processing states and returns to *Imported*/*Needs Review*. The authoritative table is `TRANSITIONS` in `StatusMachine.gs`.)

Rules worth knowing:
- `system` transitions can't be made from the dropdown or menu. The `onEdit` guard reverts them with an explanation.
- Side effects live in one place (`StatusMachine.apply`): *Sent* increments `Emails Sent`, sets first/last sent dates and computes `Next Follow-Up` from `FOLLOW_UP_INTERVAL_DAYS`. *Replied*/*Converted*/*Closed* clear it.
- Draft stage required = `initial` when 0 emails were sent, else `follow_up_n`. A draft is planned only if `Draft Stage` differs, or the ID is blank.
- **Approval record.** Entering *Approved* stores `Approval Fingerprint` = SHA-256 of (prospect ID, recipient, subject, body). Leaving *Approved* for anything but *Draft Created* clears it. The planner requires it to match the current values, so the dropdown or a bulk paste can show "Approved" without producing a draft. Re-approving an *Approved* row is allowed only if it once had a genuine approval (copy edited since); the current copy is re-checked either way.
- **Reconciliation.** *Draft Created* is automation-only, with one exception: when *Gmail Draft ID* holds an `UNCERTAIN:` marker, the user may set it to confirm the draft exists in Gmail.

## Data model (sheets)

| Sheet | Role | Key columns |
|---|---|---|
| Raw Imports | Untouched source rows | A–D system (`_Import Status`, `_Prospect ID`, `_Processed At`, `_Issues`), E+ as pasted |
| Pipeline | One row per prospect (the CRM) | `Prospect ID`, `Status`, company/contact fields, `Rule Score`, `Data Issues`, AI columns (purple), outreach/tracking (green), hidden timestamps and keys |
| AI Enrichment | Batch registry | `Batch ID`, status, prospect IDs, counts, stored prompt and last response (for audit) |
| Templates | Email templates | `Template ID`, `Stage`, `Service`, `Active`, `Subject`, `Body` |
| Config | All settings | `Section`, `Setting`, `Value`, `Description` |
| Logs | Structured log lines | timestamp, run ID, level (INFO/WARN/ERROR/DRY_RUN), module, prospect ID, message, JSON details |
| Run History | One row per action | run ID, action, mode, duration, processed/succeeded/skipped/failed, outcome |
| Dashboard | Rendered KPIs + charts | scope selector in `C2` |

Issue lists (`Data Issues`, `AI Flags`, `Outreach Issues`) use `CODE: message; CODE: message`. The codes make them machine-checkable (`BLOCKING_DATA_ISSUES`, `BLOCKING_OUTREACH_ISSUES`, `AI_RELIABILITY_FLAGS`) while staying readable.

## Key components

### Table repository (`Table.gs`)
- Columns are found by **header text**, so users can reorder columns or add their own.
- `records()` does one `getValues()` for the whole table.
- `commit()` writes only the **cells that changed** (rectangles: consecutive rows with the same changed columns, split into contiguous column runs), then appends new rows in one call. User formulas, user columns and other cells edited during a run are not rewritten. It grows the grid first if needed (new sheets have 26 columns; the Pipeline has 61).
- `cellSafe_()` prefixes text that starts with `= + - @` with an apostrophe, so it's stored as text (formula-injection guard).

### Runs and logging (`Log.gs`)
`Runs.start(action)` → `run.info/warn/error/dryRun(...)` → `run.finish(ss)`. Log lines are buffered and written in one call. The run summary goes to *Run History*. `run.outOfTime()` implements the time budget (`MAX_RUNTIME_SECONDS`, default 270 s of Apps Script's 360 s). `withDocumentLock_()` wraps every mutating orchestrator and calls `SpreadsheetApp.flush()` before releasing the lock.

### Ingestion (`Ingestion.gs`, `ProspectSource.gs`)
1. `HeaderMapper` maps headers through an alias table (`fieldAliases_()`). For example, *Company*, *Organization* and *Account Name* all mean `companyName`. Highest-priority alias wins; unmapped columns are reported, never lost.
2. `normalize()` cleans values and builds issue codes (missing/invalid website, email, size, etc.). Missing company name is fatal (row rejected).
3. Identity:
   - company = website domain, else business email domain, plus normalized name with legal suffixes removed;
   - contact = email, else `name@company`.
4. Decisions: same contact → *Duplicate* (with the existing ID and status); same company with no new contact → *Duplicate*; same company with a new contact → imported with `DUPLICATE_COMPANY` (held for review unless `ALLOW_MULTIPLE_CONTACTS_PER_COMPANY`).
5. Sequential IDs continue from the highest existing ID.

### Qualification (`Qualification.gs`)
Five weighted criteria (location, size, industry, funding, title), each *match / miss / unknown*. Score = matched weight ÷ total weight × 100. *Potential* = score if all unknowns matched. Decision order: hard exclusions → *Disqualified*; score ≥ qualify threshold → *Qualified* (or *Needs Review* if a blocking data issue exists); score ≥ review threshold → *Needs Review*; potential ≥ qualify threshold → *Needs Review* (insufficient data); otherwise *Disqualified*. Notes explain every decision, e.g. `Score 85/100 | Matched: location, size, industry, title | Missed: funding (Bootstrapped)`.

### AI enrichment (`AiEnrichment.gs`)
- **Prompt:** contact name/email fields excluded; free text (description, industry, location) redacted for email addresses, phone numbers and the contact's own name (`redactFreeText`). Org context, services (the AI may only recommend these), ICP, rules (no outside knowledge, no invented facts, verified vs inferred, placeholders only, `Hi {{first_name}},`), JSON schema, and the batch as JSON. Company data only.
- **Parse:** strips code fences and surrounding prose, accepts `{results: [...]}`, a bare array or a single object, and reports truncation and JSON errors with context.
- **Validate:** per-field types, ranges (`qualification_score` 0–100, numeric strings coerced), enums (`confidence`), length limits.
- **Reconcile:** unknown batch → whole response rejected; per result: missing ID, duplicate in response, unknown prospect, wrong batch, not awaiting → rejected; already enriched → skipped (idempotent).
- **Reliability flags** (heuristics, not fact verification): `LOW_CONFIDENCE`, `UNSUPPORTED_CLAIM` (figures/years/funding/congratulations/"recent X" not in the supplied data), `BRACKET_PLACEHOLDER`, `UNKNOWN_PLACEHOLDER`, `CONTAINS_CONTACT_INFO`, `SERVICE_NOT_OFFERED`, `SCORE_DIVERGENCE` (≥ 40 points from the rule score), `NO_GREETING_PLACEHOLDER`; `INCOMPLETE_INFO` is informational only.

### Outreach (`Outreach.gs`)
- `render()` supports `{{var}}` and `{{var|fallback}}`. Values are not trimmed (spacing in phrases such as `{{location_phrase}}` matters). Unknown or empty required variables are reported as `UNRESOLVED_PLACEHOLDER`, which blocks approval.
- Template selection: active template for the stage, preferring one whose *Service* matches the pitched service.
- Modes: `template`, `ai`, `auto` (AI only when it has no reliability flags, else template + an `AI_FALLBACK` note).
- Linter: empty subject/body, unresolved and bracket placeholders (blocking); banned phrases, length, long subject, exclamation marks (advisory).
- Re-generation never overwrites hand-edited copy. Untouched template copy is upgraded to AI copy when a reliable AI result arrives.

### Gmail drafts (`GmailDrafts.gs`)
`DraftPlanner.plan()` → per eligible prospect: `create` or `skip` with a reason (held marker, existing draft, invalid/excluded recipient, missing or stale approval, blocking issues in the current copy, no recorded send for a follow-up, invalid or synthetic origin in live mode, batch limit). `draftPlanFingerprint_()` hashes the planned creates. The menu confirms that plan, and `createDrafts_` refuses to run if the plan recomputed under the lock differs. `Mime.build()` produces RFC 2822 plain text, with RFC 2047-encoded headers, base64 UTF-8 body and CR/LF stripped from headers (blocks header injection). `AdvancedGmailGateway_` calls `Gmail.Users.Drafts.create`.

Per draft: (1) write `UNCERTAIN:<run>` to *Gmail Draft ID* plus the target stage, commit, `SpreadsheetApp.flush()`; (2) call Gmail; (3) on success replace the marker with the real ID and commit. A `UserError` raised before any request (service not enabled) clears the marker. Any other error keeps it, and the row is held for manual reconciliation. Gmail and Sheets can't share a transaction, so this design prefers a held row to a possible duplicate.

### Dashboard (`Dashboard.gs`)
`Metrics.compute()` (pure) → `renderDashboard_()`. KPI cards, pipeline distribution, funnel (timestamp-based), upcoming follow-ups, automation activity from *Run History*, and two native charts (rebuilt on refresh, never duplicated). A banner appears whenever synthetic records are in scope.

## Replaceable interfaces

```js
// ProspectSource.gs
interface ProspectSource {
  readPending(ss, cfg): { items: [{ ref, fields /* canonical keys */ }], unmappedHeaders, mappedHeaders }
  markResult(item, { importStatus, prospectId, processedAt, issues }): void
  commit(): number
}
// AiEnrichment.gs
interface EnrichmentProvider {
  requestEnrichment({ batchId, prompt, records }): { mode: 'manual', prompt } | { mode: 'sync', responseText }
}
// GmailDrafts.gs
interface DraftGateway {
  createDraft({ to, toName, subject, body }): { draftId, messageId }
}
```

Selected by `PROSPECT_SOURCE` and `ENRICHMENT_PROVIDER` on the Config sheet. Integration tests inject a gateway via `createDrafts_(ss, { gateway })`.

## Apps Script constraints and how they are handled

| Constraint | Handling |
|---|---|
| 6 min per execution | time budget + resumable idempotent steps; draft cap; write-ahead marker so a killed run holds (not repeats) an in-flight draft |
| Slow service calls | one read per table; block writes; buffered logs |
| Simple-trigger limits (`onEdit`: no authorization, 30 s) | guard only reads/writes the bound sheet |
| Concurrent executions | `LockService.getDocumentLock()`, flush before release |
| 50,000 characters per cell | stored prompts/responses truncated with "…" |
| Grid size of new sheets | `ensureSheetSize_()` before bulk writes |
| Private functions (`name_`) can't be called from menus/`google.script.run` | public `menu*` / dialog functions, private everything else (tested) |
| File load order not guaranteed | no cross-file top-level dependencies (tested by reverse loading) |
