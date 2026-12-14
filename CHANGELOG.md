# Changelog

## Documentation (2026-12-14, later)
- Shortened the README for skimming (about 3,100 → 770 words). Detail moved, not removed: results, timings and screenshots to `docs/RESULTS.md`; design decisions and the module table to `docs/ARCHITECTURE.md`; remaining limitations to `docs/ROADMAP.md`.

## Real AI round trip (2026-12-14)
- Ran the AI step with a real model: the prompt for the 10-prospect demo batch was pasted into ChatGPT (free, logged-out) and its reply imported unedited in the Google Sheet. Result: 10 accepted, 0 rejected, 1 flagged (Northbeam Payments, no description: `LOW_CONFIDENCE`, `SCORE_DIVERGENCE`).
- Saved the reply as `samples/chatgpt-response-example.json` and added a regression test that replays it and checks the template fallback for the flagged record (110 tests).
- README: *Tested with ChatGPT* section and screenshot (`docs/images/ai-import-chatgpt.png`).

## Documentation (2026-12-14)
- Added screenshots from the real Google Sheets run (`docs/images/`) and a *Verified in Google Apps Script* section to the README.
- Added a regression test for the dashboard fixes (109 tests).

## 1.1.2 (2026-12-13): fixes from the first real Google Apps Script run

Found while running the synthetic demo in a real Google Sheet (validation suite: 68/68 passed in Apps Script; full demo matched the expected outcomes exactly).

- **Config value converted to a date.** Sheets auto-converted the default `FOLLOW_UP_INTERVAL_DAYS` value `4, 7` into a date, so validation (correctly) refused to run. *Initialize Workspace* now formats the Config *Value* column as plain text before writing defaults, and the error message explains how to repair an existing sheet. The Node mock doesn't emulate Sheets' input parsing, so this could only surface in Google.
- **Very tall Pipeline rows.** Multi-line email bodies made rows grow. Pipeline rows now have a fixed height (`setRowHeightsForced`).
- **AI Flags readability.** The informational "AI noted missing info" note was written to *AI Flags* on every enriched row, burying real warnings. It now appears only in *AI Missing Info*; *AI Flags* lists review flags only (e.g. unsupported claim, low confidence).
- **Flag separator.** Multiple reasons in the demo report, import dialog and logs are now separated by "; ".
- **Dashboard "Processing errors" counted rejected AI input.** The demo's intentionally malformed or invalid AI results were logged as ERROR, so the card showed errors after a clean run. Rejected inputs are now logged as WARN (still visible in Logs and as "Failed" in Run History); ERROR is reserved for real failures.
- **Dashboard charts plotted their header row** ("Status"/"Stage" appeared as categories). Charts now use data rows only. The activity table header "Records processed" is shortened to "Records" so it fits.

109 tests pass.

## 1.1.1 (2026-12-08): fixes from the verification pass

| Issue | Fix | Regression tests |
|---|---|---|
| **Blocker:** a closed prospect (P-0001) could get a follow-up planned after *Follow-Up Due* was bulk-pasted over its status, because closing kept the approval record and the planner didn't check the recorded lifecycle. | Moving to *Closed*, *Disqualified*, *Replied* or *Converted* now withdraws the approval record. The draft planner refuses any prospect with a recorded closure, reply or conversion, even if an approval record were present. | Unit: lifecycle end withdraws approval and blocks planning. Integration: reviewer's exact sequence (close P-0001 → paste *Follow-Up Due* → preview) plans nothing, and re-approval is refused. |
| **Regression:** changing a *Follow-Up Due* recipient blocked drafting (correct), but the suggested *Approve* action failed ("Cannot move from Follow-Up Due to Approved"). | *7. Approve Selected Prospects* on a *Follow-Up Due* row that was genuinely approved before now re-validates the current recipient and copy and refreshes the approval record **in place**. Status and send history are unchanged. Refused if the row has no prior approval or its lifecycle has ended. | Unit: in-place re-approval keeps status/touch count and still validates the recipient. Integration: change recipient → re-approve → follow-up planned to the new address. |

108 tests pass (68 unit, 39 integration, 1 load-order). Reverting either fix makes its new tests fail. The synthetic demo is unchanged (11 drafts planned, 0 created). No other changes.

## 1.1.0 (2026-12-08): fixes from an independent review

An independent review of 1.0.0 (static inspection plus reproductions in a separate copy) reported eight findings. Each was checked against the code and Google's documentation before any change. **All eight were confirmed and fixed.** One wording point was qualified (see #2). No features were added and the architecture is unchanged.

| # | Severity | Finding | Verdict | Fix |
|---|---|---|---|---|
| 1 | P1 | Initialization disables every email template | **Confirmed.** Google documents that `insertCheckboxes()` "sets the value of all cells in the range to `false`". The mock didn't model this. | `Workspace.gs` applies checkbox **data validation** (`requireCheckbox()`), which renders the same checkbox and keeps values. The mock now reproduces the documented side effect. |
| 2 | P1 | An uncertain Gmail outcome can produce a duplicate draft on retry | **Confirmed.** | Write-ahead marker: before each Gmail call, `UNCERTAIN:<run>` and the stage are saved and `SpreadsheetApp.flush()`ed. On success the marker is replaced with the draft ID. On any error, lost response or killed run the marker stays, and the row is **held** (never auto-retried) until the user checks Gmail and either sets *Draft Created* (permitted only for held rows) or clears the ID. `withDocumentLock_` now flushes before releasing the lock. The "never duplicates after a timeout" claim is replaced with an accurate description. |
| 3 | P1 | Bulk (multi-cell) status edits bypass approval rules | **Confirmed.** | Approval is now an **approval record**: approving stores a SHA-256 fingerprint of prospect ID, recipient, subject and body, and leaving *Approved* withdraws it. The draft planner requires the fingerprint to match current values, so a pasted *Approved* never yields a draft, whatever the edit trigger saw. Pasted *Follow-Up Due* also needs a recorded send. The multi-cell toast now says pasted statuses don't count as approval. I didn't add sheet protection (it would prompt on every legitimate dropdown change); the fingerprint is the authoritative control. |
| 4 | P2 | Invalid safety settings fail open; origin checks are case-sensitive and unknown origins default to Real | **Confirmed.** | Booleans are strict (`TRUE/FALSE/yes/no/1/0/on/off`, any case); anything else, including blank, is a validation error that stops every action. Origins are normalized case-insensitively. An unknown origin rejects the import row, and live drafts require a valid origin. The dashboard counts anything not clearly *Real* as synthetic/unverified. |
| 5 | P2 | Confirmation not bound to the confirmed draft plan | **Confirmed** (a time-of-check/time-of-use gap). | The menu computes a fingerprint of the planned drafts (prospect, recipient, stage, subject, body). `createDrafts_` recomputes it under the lock and creates nothing if it differs. Live mode requires the fingerprint. |
| 6 | P2 | Edited outreach bypasses fresh validation; approval stays intact | **Confirmed.** | Approval and draft planning re-run the blocking checks (empty copy, `{{…}}`, `[Name]`-style placeholders) on the **current** copy, ignoring stored flags. Any edit to recipient, subject or body invalidates the approval fingerprint; re-approval re-validates. |
| 7 | P2 | Whole-row writes destroy user formulas and can overwrite concurrent edits | **Confirmed.** | `Table.commit()` writes only the application cells that changed, grouped into rectangles. Untouched cells (user formulas, user columns, cells edited by someone during a run) are never rewritten. Remaining limitation (documented): a concurrent edit to the *same* cell can still be lost. |
| 8 | P2 | "Contact names and emails are never included" is too strong | **Confirmed.** Only the dedicated fields were excluded. | Free-text prompt fields (description, industry, location) are redacted for email addresses, phone numbers (9–15 digits) and the prospect's own contact name; the prompt dialog shows the redaction count and asks the user to review. Docs now say "dedicated contact fields excluded; free text redacted for detectable contact details", and describe the claim detector as a heuristic. |

**Partial disagreement, on wording only (finding #2).** The audit is right that a deterministic identifier can't make Gmail creation idempotent, and that ambiguous outcomes need reconciliation. The fix follows that recommendation. One nuance: the original code did persist each draft ID right after a *successful* call, so duplicates required an error or a lost response, not just any timeout. The claim was still too strong and has been removed.

**Also confirmed from the audit's scope notes:**
- `gmail.compose` permits sending and reading/updating/deleting drafts. The privacy docs now separate what the scope allows from what the code does.
- Dry run makes no Gmail calls, but it writes recipients and previews to Logs/Run History. The docs say so.

### Corrected claims (docs and in-app text)
README, PRIVACY_AND_SECURITY, ARCHITECTURE, DESIGN_REVIEW, PORTFOLIO, SETUP, TESTING, TROUBLESHOOTING, ROADMAP, DEMO_VIDEO, the prompt template doc, the *Start Here* tab and the prompt dialog. Removed or qualified: "cannot read your inbox" as a property of the permission, "never included" for contact data, "exactly-once"/"never duplicates" drafts, "no side effects" for dry run, and unqualified "verification" for the claim heuristic.

### Schema change
New hidden Pipeline column **Approval Fingerprint** (added automatically by *Initialize Workspace*). Prospects approved under 1.0.0 have no approval record and must be re-approved. See SETUP › Updating.

### Testing
- **104 tests pass** (was 86): 66 unit (+9), 37 integration (+9), 1 load-order.
- Mocks now reproduce documented side effects: `insertCheckboxes()` → `false`; formulas vs values (`getFormulas`); apostrophe-forced text; flush and lock-release ordering; Gmail "draft created, response lost"; a hook to inspect the sheet during a Gmail call.
- **Mutation check:** each fix was reverted one at a time in a scratch copy; every revert made at least one regression test fail (#1 insertCheckboxes, #2 hold logic, #2 flush-before-call, #3/#6 approval check, #4 lenient booleans, #5 plan check, #6 draft-time lint, #7 full-row writes, #8 redaction).
- Full synthetic demo re-run: same outcomes as 1.0.0 (23 imported, 11 qualified, 9 enriched, 10 approved, 11 drafts planned, 0 created). `samples/` regenerated.
- **Not yet done:** execution in real Google Apps Script (OAuth, real Gmail MIME acceptance, dialog rendering). That's the next step. See SETUP › Verify.

## 1.0.0 (2026-12-07)
Initial release.
