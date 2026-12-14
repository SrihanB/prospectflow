# Recording a short demonstration video

Target length **3–4 minutes**. Hiring managers skim, so open with the problem and the result, then show the safeguards.

## Preparation (10 minutes, once)

1. Make a **copy** of your installed spreadsheet just for recording (*File › Make a copy*; the script is copied with it). Name it *ProspectFlow - Demo*.
2. Run **Setup & Demo › Run Full Demo (dry run)** once, then **Reset Demo Data**, so authorization screens don't appear on camera.
3. Browser: 1920×1080 window, zoom 100–110%, bookmarks bar hidden, notifications off, a fresh Chrome profile with no personal tabs.
4. Have a Claude or ChatGPT tab open in a new chat, signed in, with nothing personal visible.
5. Optional for the live-draft segment: on Config set `DRY_RUN = FALSE` and `ALLOW_LIVE_DRAFTS_FOR_SYNTHETIC = TRUE` (copy only!). Open Gmail › Drafts in a tab and make sure it's empty. You'll delete the drafts after recording.
6. Tools: Loom, OBS or the built-in recorder (macOS `Shift+Cmd+5`, Windows `Win+Alt+R`). Record the browser window, not the full screen.

## Shot list and script

| Time | Screen | Say (paraphrase in your own words) |
|---|---|---|
| 0:00–0:20 | *Start Here* tab | "When I did startup outreach, researching each company and writing each email by hand was the bottleneck. I built ProspectFlow to automate the repetitive parts without paying for any APIs and without ever sending email automatically." |
| 0:20–0:45 | *Raw Imports* (load demo data), then **1. Import** → alert | "This is a synthetic Apollo-style export. Import maps the columns, validates every row and catches duplicates, including one prospect we already emailed in an earlier campaign." Point at `_Import Status` / `_Issues`. |
| 0:45–1:10 | **2. Run Lead Qualification** → *Pipeline* | "Qualification is deterministic and explainable." Click a *Qualification Notes* cell: matched/missed/unknown criteria. Show a *Needs Review* row (missing email) and a *Disqualified* one. Briefly show the ICP on *Config*. |
| 1:10–1:50 | **3. Generate AI Batch Prompt** → copy → paste into Claude | "One prompt covers ten companies. Contact name and email fields are left out and contact details in descriptions are redacted; the model writes a first-name placeholder that the script fills in locally." Let the reply stream for a few seconds (or cut). |
| 1:50–2:25 | **4. Import AI Results** → *load malformed sample* → Import → error. Then *load sample response* → Import → table | "AI output is treated as untrusted input. A truncated reply is rejected without changing anything. Here, a result with an invalid score and one with an unknown ID are rejected, and this one is flagged because it congratulates the company on an $8M raise that isn't in our data." |
| 2:25–2:50 | **5. Generate Outreach**, **6. Preview Outreach** on 2–3 rows | "Reliable AI drafts are used; flagged ones automatically fall back to my template. It also works with no AI at all." Show the *Verified facts* vs *AI inferences* section. |
| 2:50–3:15 | Select rows › **7. Approve** · try setting a Disqualified row to *Approved* in the dropdown → reverted toast | "Every status change goes through a state machine, including the dropdown." |
| 3:15–3:40 | **8. Create Gmail Drafts** (dry-run report). Optional: live mode → confirmation → Gmail Drafts tab | "Dry run by default shows exactly what would be drafted. In live mode it asks for confirmation, creates drafts only for the exact copy I approved, and if a Gmail call's outcome is unknown it holds the row rather than risk a duplicate." |
| 3:40–4:00 | *Dashboard*, then *Run History*, then terminal `npm test` (optional) | "The dashboard labels synthetic data. Run History has real timings. The core logic has 110 automated tests that run in CI." |

## After recording

- Delete any drafts created in Gmail. Set `DRY_RUN = TRUE` and `ALLOW_LIVE_DRAFTS_FOR_SYNTHETIC = FALSE` again.
- Check every frame for personal information (email address in the Google account avatar, other tabs, notifications). Blur if needed.
- Add captions (most viewers watch muted). Loom and YouTube can auto-generate them; correct technical terms.
- Thumbnail: the Dashboard with the synthetic-data banner visible.

## Screenshots for the README / portfolio

| # | Screen | What to show |
|---|---|---|
| 1 | Dashboard | KPI cards + both charts + synthetic banner |
| 2 | Pipeline | Status colours, Rule Score, Qualification Notes column (widen it) |
| 3 | Raw Imports | `_Import Status` / `_Issues` showing Imported, Duplicate, Rejected, Skipped |
| 4 | AI prompt dialog | Batch metadata line (redaction count) + Copy button |
| 5 | AI import dialog | Results table with accepted, rejected and flagged rows |
| 6 | Outreach preview | One AI email with verified facts vs inferences |
| 7 | Dry-run report | Plan table + one draft body |
| 8 | Config | ICP and Safety sections |
| 9 | Run History / Logs | Measured durations and structured log lines |
| 10 | Terminal or GitHub Actions | `110 passed, 0 failed` |

Save them to `docs/images/` and reference them from the README (e.g. `![Dashboard](docs/images/dashboard.png)`).
