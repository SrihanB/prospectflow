# Privacy and security

## Permissions (OAuth scopes)

Pinned in `src/appsscript.json`, so Google can't infer broader ones:

| Scope | Why | What it can't do |
|---|---|---|
| `spreadsheets.currentonly` | Read/write **this** spreadsheet | Access any other file in your Drive |
| `script.container.ui` | Menus, dialogs, alerts | Anything outside the spreadsheet UI |
| `gmail.compose` | Create drafts via the Gmail advanced service | Read, search or delete your email |

> `GmailApp` would have required `https://mail.google.com/` (full mailbox access). Using the advanced service with `gmail.compose` is the least-privilege option. Note that Google's `gmail.compose` scope technically also permits sending. ProspectFlow contains **no code path that sends** (no `send` calls; see `GmailDrafts.gs`), and that is verified by review and tests. Revoke access anytime at <https://myaccount.google.com/permissions>.

No other scopes: no Drive, no external HTTP (`UrlFetchApp` isn't used), no triggers, no user-info.

## Data flow

- All prospect data stays in your spreadsheet in your Google account.
- **AI enrichment is manual.** You decide what to paste into Claude/ChatGPT. The generated prompt contains **company-level data only** (name, website, industry, description, location, size, funding, contact *title*). **Contact names and email addresses are never included.** The model writes `{{first_name}}`, which Apps Script fills in locally.
- Your AI provider's data policies apply to whatever you paste. Check your Claude/ChatGPT settings, e.g. whether conversations may be used for training, before pasting real prospect data.
- Nothing is sent to any server operated by this project. There isn't one.

## Safety controls against accidental outreach

1. Drafts only: there's no send functionality.
2. `DRY_RUN = TRUE` by default.
3. Live drafts require an explicit confirmation showing the exact count.
4. Only *Approved* prospects (or *Follow-Up Due*) are eligible. Approval requires a valid email and outreach without blocking issues.
5. At most one draft per prospect per sequence stage. The draft ID is persisted immediately.
6. Excluded email domains are refused at qualification and again at draft time.
7. Synthetic rows can't produce live drafts unless explicitly allowed. Demo data uses the reserved `.example` TLD (RFC 2606), which can't receive mail.
8. `DRAFT_BATCH_LIMIT` caps each run.

## Input handling

- **Formula injection:** text starting with `=`, `+`, `-` or `@` (from imports or AI output) is stored as plain text, so `=IMPORTXML(...)`-style payloads can't execute in the sheet.
- **Email header injection:** CR/LF are stripped from recipient, name and subject; non-ASCII headers are RFC 2047-encoded.
- **Dialog injection:** payloads are JSON-encoded with `<` escaped, and all dynamic text is HTML-escaped in the dialogs.
- **AI output is untrusted:** schema-validated, matched to known IDs, length-limited and checked for unsupported claims, placeholders and contact details.

## Public repository hygiene

- The repository contains **synthetic data only**. No real companies, people, addresses, Apollo exports or employer information.
- `.clasp.json` (your script ID) is git-ignored. Commit `.clasp.json.example` only.
- `.gitignore` also excludes `data/`, `exports/` and `*.private.*` for any local working files.
- Before publishing: `git grep -nE "@(gmail|yahoo|outlook)\.com|apollo\.io/" -- ':!docs' ':!src/Config.gs' ':!src/Tests.gs'` should return nothing. The only real domains in code are the personal-email list in config defaults and one unit-test string.
- Screenshots and videos: use the demo spreadsheet only. The dashboard banner makes synthetic data obvious.

## Compliance notes (not legal advice)

Cold email is regulated (e.g. CAN-SPAM in the US, CASL in Canada, GDPR/PECR in the EU/UK). ProspectFlow keeps a human in the loop for every send, but you are responsible for lawful basis, identification, opt-out handling and honouring do-not-contact requests (add those domains to `EXCLUDED_EMAIL_DOMAINS`). Use Apollo data only as permitted by your Apollo plan and terms. Don't scrape or bypass access controls.
