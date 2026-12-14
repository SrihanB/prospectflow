# ProspectFlow

**AI-assisted startup prospecting & outreach automation, built entirely on Google Sheets + Google Apps Script, with no paid services.**

ProspectFlow turns a spreadsheet into a small sales-operations application. It imports prospect lists, cleans and de-duplicates them, scores them against a configurable ideal customer profile, prepares batch prompts for Claude or ChatGPT, validates the AI's JSON response, generates personalized outreach, and creates Gmail **drafts** for human review. It never sends email on its own.

![tests](https://github.com/SrihanB/prospectflow/actions/workflows/test.yml/badge.svg)
&nbsp;Zero dependencies · 110 automated tests · MIT licensed · verified in Google Apps Script

![ProspectFlow dashboard after the synthetic demo run in Google Sheets](docs/images/dashboard.png)

> **Context.** The workflow is modelled on manual startup outreach I did at Triton Trading Group (finding startups in Apollo, researching them, writing personalized emails, tracking replies). ProspectFlow is a **new, independent portfolio implementation** inspired by that experience. It was not built for or deployed at Triton Trading Group, and the repository contains no company or prospect data: every record in it is synthetic.

---

## 1. The business problem

Outreach to startups for consulting work (marketing, web development) followed a repetitive loop:

1. Filter startups in Apollo by location, size and industry.
2. Read each company's information and find a decision-maker.
3. Decide whether the company is a good fit.
4. Write a personalized email.
5. Send it, then track follow-ups, replies and conversions by hand.

Steps 2–4 took the most time, were done one prospect at a time, and were inconsistent: fit decisions depended on who was reviewing, duplicates slipped through, and follow-ups were easy to miss.

## 2. The solution

| Manual step | ProspectFlow |
|---|---|
| Copy prospect details around | Paste an authorized Apollo CSV export once; columns are mapped automatically |
| Spot duplicates by eye | Duplicate detection by email, website domain and normalized company name, including prospects already processed |
| Judge fit per prospect | Deterministic, explainable 0–100 scoring against a configurable ICP, with hard exclusions |
| Research + write each email | One batch prompt for 10 prospects → paste into Claude/ChatGPT → paste JSON back. Validated, matched and checked for invented claims |
| Write emails without AI | Template engine with variables, fallbacks and per-service templates |
| Copy emails into Gmail | Gmail drafts created for approved prospects (dry run by default) |
| Track follow-ups in your head | Status pipeline with timestamps, follow-up scheduling and a dashboard |

**What stays manual, on purpose:** exporting from Apollo, pasting the prompt and response (one round trip per batch, not per prospect), reviewing/approving, pressing *Send* in Gmail, and recording replies. These are the points where human judgment or an account boundary belongs.

## 3. Architecture

```mermaid
flowchart LR
  A[Apollo CSV export<br/>pasted in Raw Imports] --> B[Ingestion<br/>map · normalize · validate · dedupe · IDs]
  B --> C[Qualification<br/>rule-based ICP scoring]
  C -->|Qualified| D[AI prompt builder<br/>batch, no PII]
  D -.copy/paste.-> E((Claude / ChatGPT<br/>your subscription))
  E -.JSON.-> F[AI importer<br/>parse · validate · match · claim checks]
  C -->|Qualified, no AI| G[Outreach generator<br/>template or AI copy + linter]
  F --> G
  G --> H{Human review<br/>Approve}
  H --> I[Gmail drafts<br/>dry run / live]
  I --> J[Pipeline tracking<br/>sent · follow-up · reply · conversion]
  J --> K[Dashboard + Run History]
```

Each box is a separate module with a pure, unit-tested core and a thin orchestrator that reads/writes the sheet. The external integrations (prospect source, AI provider, Gmail) sit behind small adapter interfaces, so a direct Apollo or LLM API integration can replace the manual step without touching validation, scoring or tracking. Details: **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)**.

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

## 4. Install and use

**Requirements:** a Google account. Nothing to buy, no API keys.

Quick version (full steps with screenshots-to-expect in **[docs/SETUP.md](docs/SETUP.md)**):

1. Create a new Google Sheet → **Extensions › Apps Script**.
2. Copy every file from `src/` into the project (or use `clasp push`), including `appsscript.json` (which enables the Gmail service and pins the three permissions).
3. Reload the sheet → **ProspectFlow › Setup & Demo › Initialize Workspace** → authorize.
4. Try **Setup & Demo › Run Full Demo (dry run)**.

Daily use:

| Step | Menu item |
|---|---|
| Paste Apollo export into *Raw Imports* at cell **E1** | **1. Import & Validate Prospects** |
| Tune the ICP on *Config* | **2. Run Lead Qualification** |
| Copy prompt into Claude/ChatGPT | **3. Generate AI Batch Prompt** |
| Paste the JSON reply | **4. Import AI Results** |
| (works without steps 3–4) | **5. Generate Outreach** |
| Review, edit, select rows | **6. Preview Outreach**, **7. Approve Selected Prospects** |
| Dry run first; set `DRY_RUN = FALSE` for real drafts | **8. Create Gmail Drafts** |
| After sending from Gmail | **Pipeline › Mark Selected as Sent / Replied / Converted** |

## 5. Technical decisions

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

## 6. Testing and reliability

- **110 automated tests**, run in Node with `npm test` (no dependencies) and in CI on every push:
  - **68 unit tests** in `src/Tests.gs`. The same file runs inside Google Sheets via **Run Validation Tests**.
  - **41 integration tests** that run the real menu orchestrators against a strict in-memory fake of SpreadsheetApp, Gmail, LockService and HtmlService. The fake throws when Apps Script would (range shape mismatches, writes outside the grid, 50k-character cells, unknown method names) and reproduces documented side effects (e.g. `insertCheckboxes()` resets values to `false`; formulas vs values; flush/lock ordering; a Gmail call that creates a draft but loses the response).
  - **1 load-order test** that loads all source files in reverse order, because Apps Script doesn't guarantee file order.
- Covered: ingestion, duplicate detection, qualification, AI parsing and matching, template personalization, draft planning and MIME encoding, status transitions, error handling, concurrency, timeouts, and repeated execution without duplicates. Every finding from an independent review has a regression test, and each was checked to fail when its fix is reverted ([CHANGELOG.md](CHANGELOG.md)). Matrix: **[docs/TESTING.md](docs/TESTING.md)**.
- Every action writes structured logs (*Logs*) and a measured summary (*Run History*: duration, processed, succeeded, skipped, failed).

> The Node tests use fakes. They prove the logic, not Google's servers. That's why the project was also run in a real Google Sheet (see *Verified in Google Apps Script* below). Live Gmail draft creation has so far been verified only against the fake; dry-run planning was verified in Google.

## 7. Demonstration results (synthetic data)

From `samples/demo-run-report.md`, produced by the same `runFullDemo_()` function as the menu item. **All data is fictional; nothing was sent or drafted.**

| Stage | Result |
|---|---|
| Raw rows | 28 (incl. deliberate duplicates, invalid rows, a pasted-twice header) |
| Import | 23 imported · 3 duplicates (exact, e-mail case, previously processed) · 1 rejected (no company) · 1 header row skipped |
| Qualification | 11 qualified · 7 needs review · 5 disqualified (excluded industry, size, keyword, low score) |
| AI batch | 10 prospects, ~8k-character prompt; contact name/email fields excluded, free text scanned for contact details |
| AI import | malformed response rejected with no changes · 9 accepted · 2 rejected (bad score type, unknown ID) · 2 flagged (invented "$8M" raise; low confidence) · re-import: 9 skipped |
| Outreach | 10 emails: 7 AI-assisted, 3 template (incl. 2 automatic fallbacks from flagged AI drafts) |
| Gmail (dry run) | 11 drafts planned (10 first-touch + 1 due follow-up), 0 created |

**Manual actions for a batch of 10 prospects.** These are counted from the workflow design, not timed:

| Activity | Manual workflow | With ProspectFlow |
|---|---|---|
| Check each company against criteria | 10 judgments | 0 (rule-based); only *Needs Review* rows need a look |
| Check for duplicates / already contacted | 10 lookups | 0 |
| Research and write each email | 10 drafts from scratch | 1 prompt round trip + review of 10 drafts |
| Put emails into Gmail | 10 copy/pastes | 1 menu action (with confirmation) |
| Send | 10 | 10 (deliberately still manual) |
| Record status and next follow-up date | 10+ edits | 1 menu action on selected rows; dates computed |

**Measurable vs not measured.** ProspectFlow measures records processed, outcomes and run durations (Run History). It does **not** claim hours saved, response rates or conversions: in the demo, the only "sent" and "converted" figures come from two clearly labelled synthetic rows, and the dashboard shows a banner whenever synthetic data is included. Measure your own runs in Apps Script and report those numbers.

## Verified in Google Apps Script

Beyond the Node test suite, the project was deployed with `clasp` to a real Google Sheet and run end to end (December 2026):

| Check | Result in Google |
|---|---|
| In-sheet validation suite (*Run Validation Tests*) | **68 passed, 0 failed** in 233 ms |
| Full synthetic demo (*Run Full Demo*, dry run) | Every outcome matched the Node tests exactly: 23 imported / 3 duplicates / 1 rejected / 1 skipped; 11 qualified; 9 AI-enriched, 2 flagged, 2 rejected; 10 emails (7 AI, 3 template); 11 drafts planned, **0 created** |
| End-to-end time | ~43 s including a 12 s demo-data reset; each workflow step took 0.3–3.6 s (*Run History*) |
| Processing errors after a clean run | 0 (rejected AI inputs are logged as warnings) |
| Real AI round trip (ChatGPT, free, logged-out) | Prompt for 10 prospects pasted into ChatGPT; its JSON reply pasted back unedited: **10 accepted, 0 rejected, 1 flagged** (Northbeam Payments, the record with no description: `LOW_CONFIDENCE` and `SCORE_DIVERGENCE`) |

### Tested with ChatGPT (free, logged-out)

The AI step was run with a real model rather than the built-in sample response: the generated prompt went to ChatGPT (free tier, not signed in), and its reply was pasted into *Import AI Results* exactly as returned. ChatGPT followed the schema without fixes. It also did what the prompt asks for the one prospect with no company description: it gave low confidence, scored it 55 instead of 95 and wrote a neutral introduction instead of inventing details. ProspectFlow flagged that record for review. The reply is saved as [`samples/chatgpt-response-example.json`](samples/chatgpt-response-example.json), and a test replays it on every CI run; the replay also checks that the flagged record falls back to template outreach while the other nine keep their AI drafts. The prompt is model-agnostic, but this round trip has been done only with ChatGPT so far.

<p align="center"><img src="docs/images/ai-import-chatgpt.png" alt="Import AI Results dialog after pasting ChatGPT's reply: 10 accepted (1 flagged for review), 0 rejected" width="640"></p>

The first real run also surfaced issues that no mock could catch, such as Sheets auto-converting the config value `4, 7` into a date. They're fixed and documented in [CHANGELOG.md](CHANGELOG.md) (1.1.2).

### Screenshots

**Rule-based qualification**: every decision is explained (Pipeline tab).
![Pipeline with qualification scores and notes](docs/images/pipeline-qualification.png)

**AI enrichment**: only results that need attention are flagged, here an invented "$8M" funding claim and a low-confidence result.
![Pipeline AI columns with flags](docs/images/pipeline-ai.png)

**AI response validation and the draft plan**: malformed or unknown results are rejected; flagged drafts fall back to the template; 11 drafts would be created in dry run.
![Demo report: AI validation and draft plan](docs/images/demo-ai-validation-plan.png)

**Generated drafts**: placeholders filled locally, signature appended, follow-up uses a reply-style subject.
![Draft contents](docs/images/draft-contents.png)

<details>
<summary>More: demo steps, dashboard charts, Run History, in-sheet tests</summary>

![Demo steps with measured timings](docs/images/demo-steps.png)
![Dashboard activity table and charts](docs/images/dashboard-charts.png)
![Run History](docs/images/run-history.png)
![In-sheet validation tests](docs/images/validation-tests.png)

</details>

## 8. Current manual integration steps

| Integration | v1 (free) | Why |
|---|---|---|
| Apollo | Authorized CSV export pasted into *Raw Imports* | No paid API; no scraping or bypassing access controls |
| LLM | Copy prompt → paste JSON reply | Uses your existing Claude/ChatGPT subscription; no API credits |
| Gmail | Drafts via built-in advanced service; you press Send | Human approval before anything leaves your account |
| Replies/conversions | Recorded with menu actions | No inbox read permission by design |

## 9. Future API integrations

Both adapters are already isolated behind interfaces (`ProspectSource.gs`, `AiEnrichment.gs`):

- **Apollo API**: implement `ApolloApiSource_.readPending()` with `UrlFetchApp`, store the key in `PropertiesService` (never in the sheet), map responses to the canonical fields, and keep a cursor. Ingestion, de-duplication and qualification stay unchanged.
- **LLM API**: implement `LlmApiProvider_.requestEnrichment()` to call an LLM API with the same prompt and return `{mode: 'sync', responseText}`. The response then goes through the existing parse → validate → reconcile path. Add a time-driven trigger to process batches.

Code sketches, quotas and the rest of the roadmap: **[docs/ROADMAP.md](docs/ROADMAP.md)**.

## Known limitations

- Replies and sends are recorded manually (no inbox access by design).
- If a Gmail call's outcome is unknown, the row is held and you must check Gmail Drafts yourself (set *Draft Created*, or clear the *Gmail Draft ID* to retry). This is deliberate: guessing could create duplicates.
- Statuses pasted over several cells can't be validated by the edit trigger. They are ignored for drafting (no approval record), but the cells keep whatever was pasted.
- Only the cells a run changes are written. A user editing the *same* cell while a run is writing it can still lose that edit.
- Dry run makes no Gmail calls, but it writes previews (recipient, subject, body excerpt) to *Logs* and *Run History*.
- Redaction catches email addresses, phone numbers and the prospect's own contact name in free text. Other personal details (e.g. someone else's name) aren't detected; review prompts before pasting.
- Follow-up drafts are new messages, not replies in the original thread.
- The claim detector is a heuristic: it catches figures, funding, congratulations and "recent X" claims, but it can't verify every sentence. That's why a human approves every email.
- Apps Script quotas apply (6-minute executions; Gmail API rate limits). The defaults keep runs well inside them.
- Google Sheets may convert values such as `11-50` into dates when pasted. Format the column as plain text first. ProspectFlow flags these.

## Repository layout

```
src/            Apps Script source (.gs, .html, appsscript.json): what you deploy
test/           Node harness: strict Apps Script fakes, integration tests, runner
samples/        Synthetic CSV, AI prompt/response (valid + malformed), config/templates, demo report
prompts/        Reusable AI enrichment prompt template and guidance
scripts/        generate-samples.js (keeps samples/ in sync with the code; checked in CI)
docs/           Setup, architecture, design review, testing, troubleshooting, privacy, roadmap, demo video, portfolio copy
docs/images/    Screenshots from the real Google Sheets run
```

## Documentation

[Changelog & review fixes](CHANGELOG.md) · [Setup](docs/SETUP.md) · [Architecture](docs/ARCHITECTURE.md) · [Design review & MVP scope](docs/DESIGN_REVIEW.md) · [Testing](docs/TESTING.md) · [Troubleshooting](docs/TROUBLESHOOTING.md) · [Privacy & security](docs/PRIVACY_AND_SECURITY.md) · [Roadmap](docs/ROADMAP.md) · [Recording a demo video](docs/DEMO_VIDEO.md) · [Portfolio copy](docs/PORTFOLIO.md) · [AI prompt template](prompts/ai-enrichment-prompt.md)

## License

[MIT](LICENSE). It's permissive and widely recognized, so anyone can read, run and adapt the project, which suits a portfolio piece.
