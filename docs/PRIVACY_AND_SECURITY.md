# Privacy and security

## Permissions (OAuth scopes)

Pinned in `src/appsscript.json`, so Google can't infer broader ones:

| Scope | Why ProspectFlow needs it | What the scope itself allows |
|---|---|---|
| `spreadsheets.currentonly` | Read/write **this** spreadsheet | Only the spreadsheet the script is bound to (no other Drive files) |
| `script.container.ui` | Menus, dialogs, alerts | UI inside the spreadsheet |
| `gmail.compose` | Create drafts (`Gmail.Users.Drafts.create`) | Google: *"Manage drafts and send emails"* (a restricted scope). It **can** read, update and delete drafts and **send** email. It doesn't grant reading your inbox. |

**What the code does vs what the permission allows.** The only Gmail operation in the code is `drafts.create`; there is no send, draft listing, reading or deletion. An automated test scans the source for send calls, `GmailApp`, `MailApp`, `UrlFetchApp` and `DriveApp` and checks the manifest has exactly these three scopes. Still, **the permission does not enforce "drafts only"**: that guarantee comes from the code, which you can review (start with `GmailDrafts.gs`). `GmailApp` would have needed `https://mail.google.com/` (full mailbox access), so this is the narrowest scope that can create drafts.

No other scopes: no Drive, no external HTTP (`UrlFetchApp` isn't used), no triggers, no user-info. Revoke access anytime at <https://myaccount.google.com/permissions>.

## Data flow

- All prospect data stays in your spreadsheet in your Google account. Nothing is sent to any server operated by this project. There isn't one.
- **AI enrichment is manual.** You decide what to paste into Claude/ChatGPT. The prompt includes company fields (name, website, industry, description, location, size, funding) and the contact's **title**. The dedicated **contact name and email fields are excluded**. Free-text fields (description, industry, location) are scanned, and email addresses, phone numbers (9–15 digits) and the prospect's own contact name are replaced with `(… removed)`. The prompt dialog shows the count.
- **What redaction cannot do:** it can't recognise other personal details in free text (another person's name, a home address). The prompt is shown in full before you copy it: review it, especially for data you didn't write yourself.
- Your AI provider's data policies apply to whatever you paste. Check your Claude/ChatGPT settings (e.g. whether conversations may be used for training) before pasting real prospect data.
- **Logs contain personal data.** *Logs* and *Run History* record prospect IDs and, for draft runs (including dry runs), recipient addresses, subjects and body excerpts (up to 1,500 characters). They stay in your spreadsheet. Delete old log rows if you don't need them.

## Safety controls against accidental outreach

1. No code path sends email; only drafts are created, and you send them from Gmail.
2. `DRY_RUN = TRUE` by default. Dry run makes **no Gmail API calls**, but it does write previews to Logs and Run History. Safety switches are strict: a blank or misspelled value is a configuration error, never "FALSE".
3. Live drafts require `DRY_RUN = FALSE` **and** confirmation of an exact plan. If any recipient, email, stage or count changes before the run takes the lock, nothing is created.
4. Only prospects approved through **7. Approve Selected Prospects** are eligible. Approval stores a fingerprint of recipient, subject and body. At draft time it must match the current values, and the current copy is re-checked for blocking problems (empty, `{{…}}`, `[Name]`-style placeholders). Statuses pasted in bulk or edited copy therefore never produce a draft until re-approved.
5. Write-ahead marker: before each Gmail call an `UNCERTAIN:` marker is saved and flushed. If the outcome is unknown, the row is held for you to reconcile instead of being retried, so ProspectFlow never creates a second draft for the same stage on its own. (It can't make Gmail and Sheets transactional. If the marker is held, check Gmail Drafts.)
6. Excluded email domains are refused at qualification and again at draft time.
7. Live drafts require a valid Data Origin (`Real`/`Synthetic`, any case; anything else is refused). Synthetic rows are refused unless `ALLOW_LIVE_DRAFTS_FOR_SYNTHETIC = TRUE`. Demo data uses the reserved `.example` TLD (RFC 2606), which can't receive mail.
8. `DRAFT_BATCH_LIMIT` caps each run.

## Input handling

- **Formula injection:** text starting with `=`, `+`, `-` or `@` (from imports or AI output) is stored as plain text, so `=IMPORTXML(...)`-style payloads can't execute in the sheet.
- **Your own formulas:** runs write only the application cells that changed, so formulas you add (in your own columns or untouched cells) are preserved.
- **Email header injection:** CR/LF are stripped from recipient, name and subject; non-ASCII headers are RFC 2047-encoded.
- **Dialog injection:** payloads are JSON-encoded with `<` escaped, and all dynamic text is HTML-escaped in the dialogs.
- **AI output is untrusted:** schema-validated, matched to known IDs, length-limited and scanned with heuristics for unsupported claims, placeholders and contact details. The claim check is a heuristic (figures, years, money, funding words, congratulations, "recent X"), not fact verification. A human approves every email.

## Public repository hygiene

- The repository contains **synthetic data only**. No real companies, people, addresses, Apollo exports or employer information.
- `.clasp.json` (your script ID) is git-ignored. Commit `.clasp.json.example` only.
- `.gitignore` also excludes `data/`, `exports/` and `*.private.*` for any local working files.
- Before publishing: `git grep -nE "@(gmail|yahoo|outlook)\.com|apollo\.io/" -- ':!docs' ':!src/Config.gs' ':!src/Tests.gs'` should return nothing. The only real domains in code are the personal-email list in config defaults and one unit-test string.
- Screenshots and videos: use the demo spreadsheet only. The dashboard banner makes synthetic data obvious.

## Compliance notes (not legal advice)

Cold email is regulated (e.g. CAN-SPAM in the US, CASL in Canada, GDPR/PECR in the EU/UK). ProspectFlow keeps a human in the loop for every send, but you are responsible for lawful basis, identification, opt-out handling and honouring do-not-contact requests (add those domains to `EXCLUDED_EMAIL_DOMAINS`). Use Apollo data only as permitted by your Apollo plan and terms. Don't scrape or bypass access controls.
