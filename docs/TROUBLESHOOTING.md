# Troubleshooting

Start with the **Logs** tab: every action writes lines tagged with a Run ID, level and prospect ID. **Run History** shows one row per action with its outcome.

## Installation

| Symptom | Cause / fix |
|---|---|
| No **ProspectFlow** menu | Reload the spreadsheet and wait ~5 s. Check that `Menu.gs` exists and the project saved without syntax errors (the editor marks the line). |
| "Google hasn't verified this app" | Expected for personal scripts. Click **Advanced › Go to … (unsafe)**. Admin-managed Workspace accounts may block this; use a personal account. |
| `ReferenceError: Gmail is not defined` / "Gmail advanced service is not enabled" | The manifest wasn't applied. Check that `appsscript.json` matches `src/appsscript.json`, or add it via **Services (+) › Gmail API**. |
| "You do not have permission to call…" / missing scope | The manifest's `oauthScopes` were edited or not saved. Restore them, save, run any menu item, and re-authorize. |
| Script function not found: `menuImport` | A file is missing or was named differently. All 18 `.gs` files must be present. |
| `ReferenceError` mentioning a constant right after install | One of the source files was pasted only partially. Compare file lengths with the repository. |

## Importing

| Symptom | Fix |
|---|---|
| "Could not find a company name column" | Paste the export so its **header row is in row 1 starting at E1**. Accepted headers: *Company, Company Name, Organization, Account Name*. Add aliases in `fieldAliases_()` (`ProspectSource.gs`) if your export differs. |
| "Raw Imports has data in columns A-D" | Columns A–D are reserved for import status. Move the data so it starts at E1, then re-run Initialize Workspace. |
| Employee counts flagged "converted to a date" | Sheets turned ranges like `11-50` into dates. Select the columns, choose **Format › Number › Plain text**, and paste again (into new rows). |
| A row was not imported again after I fixed it | By design, rows with an `_Import Status` aren't reprocessed. Fix the data on the *Pipeline* row and use **Pipeline › Re-qualify Selected Rows**, or clear the row's `_Import Status` cell to re-import it. |
| Everything is "Duplicate" | The rows are already in the Pipeline (matched by email, domain or company name). The `_Issues` column names the existing prospect ID. |
| A second contact at a company is held in Needs Review | `ALLOW_MULTIPLE_CONTACTS_PER_COMPANY = FALSE`. Set it to TRUE or review manually. |

## Qualification

| Symptom | Fix |
|---|---|
| "Please fix the Config sheet" | The message lists each invalid setting (e.g. review threshold above qualify threshold). |
| "DRY_RUN must be TRUE or FALSE" | Safety switches are strict: blank or misspelled values stop every action rather than being treated as FALSE. Type TRUE or FALSE. |
| Good prospects in Needs Review | Read *Qualification Notes*: "Insufficient data" means unknown fields; "needs review: No contact email" means a blocking data issue. |
| Changed the ICP but nothing changed | Qualification only processes *Imported* rows. Select rows and use **Re-qualify Selected Rows**. |

## AI enrichment

| Symptom | Fix |
|---|---|
| "The JSON appears to be cut off" | The reply was truncated. Ask the AI to "continue", or lower `AI_BATCH_SIZE` (e.g. 5) and regenerate. |
| "not valid JSON … Near: …" | The AI added comments or trailing commas. Ask it to "return only valid JSON". The snippet shows where the problem is. |
| "Unknown batch_id" | You pasted a reply for a different or released batch. Use **Pipeline › Show Latest AI Prompt** to regenerate it, or remove `batch_id` to match by prospect status. |
| "is not awaiting AI enrichment" | That prospect isn't in a pending batch (released, disqualified, or never requested). |
| Some results rejected, others accepted | Expected: each result is validated separately. Rejected prospects stay *Awaiting AI Enrichment*. Paste a corrected reply for just those. The batch shows *Partially Imported*. |
| Lost the prompt / never got a reply | **Pipeline › Release Pending AI Requests** returns them to *Qualified*. |
| AI copy not used | In `auto` mode, flagged AI drafts (low confidence, unsupported claim, placeholders) fall back to the template. *Outreach Issues* shows `AI_FALLBACK` and the reason. |

## Outreach and approval

| Symptom | Fix |
|---|---|
| "Cannot approve: generate outreach first" | Run **5. Generate Outreach**. |
| "Cannot approve: fix the outreach issues first (UNRESOLVED_PLACEHOLDER…)" | A template uses a variable with no value (e.g. typo `{{frist_name}}`). Fix the template and **Regenerate Outreach for Selected Rows**, or edit the email cell. |
| My edits disappeared | They don't get overwritten automatically. Only **Regenerate Outreach for Selected Rows** overwrites, and it asks first. |

## Gmail drafts

| Symptom | Fix |
|---|---|
| Only a dry-run report appears | `DRY_RUN = TRUE` (default). Set it to `FALSE` on Config. |
| "Synthetic record: live drafts are disabled" | Demo rows can't create live drafts unless `ALLOW_LIVE_DRAFTS_FOR_SYNTHETIC = TRUE`. |
| "A draft for this stage already exists" | Duplicate prevention. If you deleted the draft in Gmail, set Status back to *Approved* (this clears the draft ID) and run again. |
| *Gmail Draft ID* shows `UNCERTAIN:R-…` / "Held: an earlier Gmail call … had an unknown outcome" | The Gmail call errored, its response was lost, or the run was stopped mid-call, so ProspectFlow can't know whether the draft exists and won't guess. Open **Gmail › Drafts** and search for the recipient. **Draft is there:** set Status to *Draft Created* (allowed only in this situation). **Draft is not there:** clear the *Gmail Draft ID* cell and run **8. Create Gmail Drafts** again. *Last Error* shows the original error. |
| "No approval record: the status was not set by 7. Approve Selected Prospects" | The row shows *Approved* but was pasted or typed, not approved through the menu. Set it to *Qualified* (or *Enriched*), then **7. Approve Selected Prospects**. |
| "Recipient, subject or body changed after approval" | You edited the email or address after approving. Review it, then **7. Approve Selected Prospects** again (re-checks the current copy). |
| "The draft plan changed after you confirmed it" | Something changed between the confirmation dialog and the run (an edit, a status change, another user). Nothing was created. Run step 8 again to review the new plan. |
| "Data Origin … is not Real or Synthetic" | Fix the *Data Origin* cell (any case of Real/Synthetic is accepted). Live drafts are refused until it's valid. |
| "DRAFT_BATCH_LIMIT reached" | Run the action again; drafts are created in batches (default 25). |

## Status and pipeline

| Symptom | Fix |
|---|---|
| My Status change was reverted | The move isn't allowed. The toast explains why and lists the allowed statuses. See the state diagram in [ARCHITECTURE.md](ARCHITECTURE.md). |
| "Statuses pasted in bulk are not validated and do not count as approval" | Pasting many statuses at once can't be checked by the edit trigger. The pasted values stay, but pasted *Approved* rows won't get drafts. Use the Pipeline menu (or 7. Approve) for bulk changes. |
| No follow-ups appear | Run **Pipeline › Refresh Follow-Ups**. Follow-ups are due `FOLLOW_UP_INTERVAL_DAYS` after each *Mark Sent*. |

## Runtime

| Symptom | Fix |
|---|---|
| "Another ProspectFlow action is still running" | Wait a few seconds; another action (or a double-click) holds the lock. |
| "Stopped early to stay within the Apps Script time limit" | Run the same action again. Completed work is never repeated. |
| "Exceeded maximum execution time" | Lower `MAX_RUNTIME_SECONDS`, `AI_BATCH_SIZE` or `DRAFT_BATCH_LIMIT`. |
| Dashboard looks stale | **Refresh Dashboard** (it also refreshes after each action). Check the *Data scope* cell (C2). |

Still stuck? Run **Run Validation Tests**. If those pass, the problem is data or configuration, not code.
