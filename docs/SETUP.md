# Setup and installation

This takes about 10 minutes. You need a Google account and nothing else. No API keys, billing or Google Cloud project setup.

> **What I could not do for you:** this repository was built and tested in a Node harness that imitates Apps Script. Deploying into your Google account, granting permissions and the first live run are steps only you can perform. They are listed below.

---

## Option A: copy and paste (no tools needed)

### 1. Create the spreadsheet
1. Go to <https://sheets.new> and name the file (e.g. *ProspectFlow - Demo*).
2. **Extensions › Apps Script** opens the script editor bound to this spreadsheet.

### 2. Add the manifest (permissions + Gmail service)
1. In the editor, click the gear icon (**Project Settings**) and tick **Show "appsscript.json" manifest file in editor**.
2. Back in **Editor**, open `appsscript.json` and replace its contents with [`src/appsscript.json`](../src/appsscript.json).
3. Change `"timeZone"` to your time zone if you are not in India (e.g. `"America/New_York"`). Follow-up dates use it.

The manifest does two things:
- **Enables the Gmail advanced service.** You should now see **Gmail** under *Services* in the left sidebar. If you don't, click **Services (+) › Gmail API › Add**.
- **Pins exactly three permissions:** this spreadsheet only, create Gmail drafts (`gmail.compose`), and show menus/dialogs.

### 3. Add the source files
Delete the default `Code.gs`. Then for each file in `src/`:

- **Script files** (click **+ › Script**, type the name *without* `.gs`, paste the contents):
  `AiEnrichment`, `Config`, `Constants`, `Dashboard`, `DemoData`, `GmailDrafts`, `Ingestion`, `Log`, `Menu`, `Outreach`, `Pipeline`, `ProspectSource`, `Qualification`, `StatusMachine`, `Table`, `Tests`, `Utils`, `Workspace` (18 files)
- **HTML files** (click **+ › HTML**, type the name without `.html`):
  `ImportDialog`, `PromptDialog`, `ReportDialog` (3 files)

File order in the editor does not matter (this is tested).

Click **Save** (disk icon).

### 4. Authorize and initialize
1. Return to the spreadsheet and **reload the page**. After a few seconds a **ProspectFlow** menu appears.
2. **ProspectFlow › Setup & Demo › Initialize Workspace**.
3. Google asks for authorization:
   - Choose your account.
   - Because this is your own unpublished script, Google shows **"Google hasn't verified this app."** Click **Advanced › Go to *(project name)* (unsafe)**. This is normal for personal Apps Script projects.
   - Review the three permissions (see [Privacy & security](PRIVACY_AND_SECURITY.md)) and click **Allow**.
4. Run **Initialize Workspace** again if the first click only triggered authorization. You'll see the tabs: *Start Here, Dashboard, Pipeline, Raw Imports, AI Enrichment, Templates, Config, Logs, Run History*.

> **Google Workspace (work/school) accounts:** an administrator may block unverified scripts or Gmail scopes. Use a personal Gmail account for the demo if that happens.

### 5. Verify the installation
1. **ProspectFlow › Setup & Demo › Run Validation Tests**: should report `68 passed, 0 failed` and write a *Test Results* tab.
2. **ProspectFlow › Setup & Demo › Run Full Demo (dry run)**: loads 28 synthetic rows and runs every step. Expect *"11 draft(s) would be created"*. Nothing is drafted or sent.
3. Open **Run History** to see the real Apps Script timings for each step. These are the numbers to quote, not the Node timings.

---

## Option B: clasp (command line)

```bash
npm install -g @google/clasp
clasp login
# Enable the Apps Script API once: https://script.google.com/home/usersettings
```

1. Create the spreadsheet and open **Extensions › Apps Script** (as in A.1).
2. **Project Settings › Script ID** › copy.
3. In the repository:
   ```bash
   cp .clasp.json.example .clasp.json     # paste your Script ID (this file is git-ignored)
   npm test                               # optional: 109 local tests
   clasp push -f                          # uploads src/ incl. appsscript.json
   ```
4. Continue with **A.4**.

---

## Going live with real prospects

Use a **separate spreadsheet** for real data. Demo data and real data are kept apart deliberately: the demo refuses to run in a sheet that contains real prospects.

1. Install as above in a new spreadsheet and run **Initialize Workspace** (skip the demo).
2. **Config sheet:** set your sender identity, `SERVICES`, ICP (`TARGET_LOCATIONS`, `TARGET_INDUSTRIES`, sizes, titles, exclusions), scoring weights and thresholds. Leave `DEFAULT_DATA_ORIGIN = Real`.
3. **Templates sheet:** rewrite the templates in your own voice. Keep `{{first_name}}` and `{{signature}}`.
4. **Raw Imports:** select column E onward and set **Format › Number › Plain text** (prevents `11-50` becoming a date), then paste your authorized Apollo export **including its header row at cell E1**.
5. Run steps **1 → 8**. Keep `DRY_RUN = TRUE` until the dry-run preview looks right.
6. Set `DRY_RUN = FALSE` (exactly TRUE/FALSE; anything else is rejected) and run **8. Create Gmail Drafts**. You'll be asked to confirm the exact number of drafts. If anything changes before it runs, nothing is created and you're asked again. Review and send each one yourself from Gmail.
   - If a row's *Gmail Draft ID* shows `UNCERTAIN:…`, Gmail's response was lost or failed. Check Gmail › Drafts: if the draft is there, set the Status to *Draft Created*; if not, clear the *Gmail Draft ID* cell and run step 8 again.
   - If you edit an approved email or recipient, approve it again (step 7). Drafts are only created for the exact copy you approved.
7. After sending, select the rows and **Pipeline › Mark Selected as Sent**. Use **Pipeline › Refresh Follow-Ups** daily (or whenever you work the list).

### Optional: record a live draft for your demo video
Synthetic rows are blocked from live drafts. To show real draft creation on video, use a **copy** of the demo spreadsheet, set `DRY_RUN = FALSE` and `ALLOW_LIVE_DRAFTS_FOR_SYNTHETIC = TRUE`, and create drafts. They are addressed to reserved `.example` domains that can never receive mail. Delete the drafts afterwards.

---

## Updating to a new version

Replace the `.gs`/`.html` files (or `clasp push -f`) and run **Initialize Workspace** again. It only adds missing columns, settings and templates. It never deletes data or overwrites your settings.

> **Upgrading from 1.0.0:** Initialize adds the hidden *Approval Fingerprint* column. Prospects approved under 1.0.0 have no approval record, so re-approve them (select › **7. Approve Selected Prospects**; for rows already showing *Approved*, move them to *Qualified*/*Enriched* first). Make sure `DRY_RUN` and `ALLOW_LIVE_DRAFTS_FOR_SYNTHETIC` are exactly TRUE or FALSE.

## Uninstalling

Delete the spreadsheet. To revoke permissions: <https://myaccount.google.com/permissions> › your project › **Remove access**.
