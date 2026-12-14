# Results and evidence

All data is synthetic. Nothing was sent.

## Verified in Google Apps Script

The project was deployed with `clasp` to a real Google Sheet and run end to end (December 2026):

| Check | Result in Google |
|---|---|
| In-sheet validation suite (*Run Validation Tests*) | **68 passed, 0 failed** in 233 ms |
| Full synthetic demo (*Run Full Demo*, dry run) | Every outcome matched the Node tests exactly: 23 imported / 3 duplicates / 1 rejected / 1 skipped; 11 qualified; 9 AI-enriched, 2 flagged, 2 rejected; 10 emails (7 AI, 3 template); 11 drafts planned, **0 created** |
| End-to-end time | ~43 s including a 12 s demo-data reset; each workflow step took 0.3–3.6 s (*Run History*) |
| Processing errors after a clean run | 0 (rejected AI inputs are logged as warnings) |
| Real AI round trip (ChatGPT, free, logged-out) | Prompt for 10 prospects pasted into ChatGPT; its JSON reply pasted back unedited: **10 accepted, 0 rejected, 1 flagged** (Northbeam Payments, the record with no description: `LOW_CONFIDENCE` and `SCORE_DIVERGENCE`) |

The Node tests use fakes. They prove the logic, not Google's servers, which is why the project was also run in a real Google Sheet. Live Gmail draft creation has so far been verified only against the fake; dry-run planning was verified in Google.

The first real run also surfaced issues that no mock could catch, such as Sheets auto-converting the config value `4, 7` into a date. They're fixed and documented in [CHANGELOG.md](../CHANGELOG.md) (1.1.2).

## Tested with ChatGPT (free, logged-out)

The AI step was run with a real model rather than the built-in sample response: the generated prompt went to ChatGPT (free tier, not signed in), and its reply was pasted into *Import AI Results* exactly as returned. ChatGPT followed the schema without fixes. It also did what the prompt asks for the one prospect with no company description: it gave low confidence, scored it 55 instead of 95 and wrote a neutral introduction instead of inventing details. ProspectFlow flagged that record for review.

The reply is saved as [`samples/chatgpt-response-example.json`](../samples/chatgpt-response-example.json), and a test replays it on every CI run; the replay also checks that the flagged record falls back to template outreach while the other nine keep their AI drafts. The prompt is model-agnostic, but this round trip has been done only with ChatGPT so far.

![Import AI Results dialog after pasting ChatGPT's reply](images/ai-import-chatgpt.png)

## Demonstration results (synthetic data)

From [`samples/demo-run-report.md`](../samples/demo-run-report.md), produced by the same `runFullDemo_()` function as the menu item.

| Stage | Result |
|---|---|
| Raw rows | 28 (incl. deliberate duplicates, invalid rows, a pasted-twice header) |
| Import | 23 imported · 3 duplicates (exact, e-mail case, previously processed) · 1 rejected (no company) · 1 header row skipped |
| Qualification | 11 qualified · 7 needs review · 5 disqualified (excluded industry, size, keyword, low score) |
| AI batch | 10 prospects, ~8k-character prompt; contact name/email fields excluded, free text scanned for contact details |
| AI import | malformed response rejected with no changes · 9 accepted · 2 rejected (bad score type, unknown ID) · 2 flagged (invented "$8M" raise; low confidence) · re-import: 9 skipped |
| Outreach | 10 emails: 7 AI-assisted, 3 template (incl. 2 automatic fallbacks from flagged AI drafts) |
| Gmail (dry run) | 11 drafts planned (10 first-touch + 1 due follow-up), 0 created |

## Manual actions for a batch of 10 prospects

These are counted from the workflow design, not timed:

| Activity | Manual workflow | With ProspectFlow |
|---|---|---|
| Check each company against criteria | 10 judgments | 0 (rule-based); only *Needs Review* rows need a look |
| Check for duplicates / already contacted | 10 lookups | 0 |
| Research and write each email | 10 drafts from scratch | 1 prompt round trip + review of 10 drafts |
| Put emails into Gmail | 10 copy/pastes | 1 menu action (with confirmation) |
| Send | 10 | 10 (deliberately still manual) |
| Record status and next follow-up date | 10+ edits | 1 menu action on selected rows; dates computed |

**Measurable vs not measured.** ProspectFlow measures records processed, outcomes and run durations (Run History). It does **not** claim hours saved, response rates or conversions: in the demo, the only "sent" and "converted" figures come from two clearly labelled synthetic rows, and the dashboard shows a banner whenever synthetic data is included. Measure your own runs in Apps Script and report those numbers.

## Screenshots

**Rule-based qualification**: every decision is explained (Pipeline tab).
![Pipeline with qualification scores and notes](images/pipeline-qualification.png)

**AI enrichment**: only results that need attention are flagged, here an invented "$8M" funding claim and a low-confidence result.
![Pipeline AI columns with flags](images/pipeline-ai.png)

**AI response validation and the draft plan**: malformed or unknown results are rejected; flagged drafts fall back to the template; 11 drafts would be created in dry run.
![Demo report: AI validation and draft plan](images/demo-ai-validation-plan.png)

**Generated drafts**: placeholders filled locally, signature appended, follow-up uses a reply-style subject.
![Draft contents](images/draft-contents.png)

**Demo steps with measured timings**
![Demo steps with measured timings](images/demo-steps.png)

**Dashboard activity table and charts**
![Dashboard activity table and charts](images/dashboard-charts.png)

**Run History**
![Run History](images/run-history.png)

**In-sheet validation tests**
![In-sheet validation tests](images/validation-tests.png)
