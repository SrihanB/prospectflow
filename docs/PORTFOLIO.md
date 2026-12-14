# Portfolio copy

## One-liner
An AI-assisted prospecting and outreach system built on Google Sheets and Apps Script. It qualifies startups, drafts personalized emails with Claude/ChatGPT and keeps a human in control of every send, at zero added cost.

## Short description (website card, ~60 words)
**ProspectFlow** automates the repetitive parts of B2B startup outreach: importing Apollo exports, de-duplicating and scoring prospects against an ideal customer profile, preparing batch AI research prompts, validating the AI's JSON, generating personalized emails and creating Gmail drafts for review. Built on Google Sheets + Apps Script with no paid APIs, 110 automated tests and narrowly scoped permissions.

## Project page (~250 words)

**Problem.** When I did outreach to startups for consulting services, most of the time went into the same loop for every company: check it against our criteria, find the right person, read up on the business and write a personalized email, then track follow-ups by hand. It was slow and inconsistent.

**What I built.** ProspectFlow turns a Google Sheet into a lightweight sales-ops application. It imports an Apollo export, normalizes and validates every record, and catches duplicates, including companies already contacted. Each prospect gets an explainable fit score from configurable rules. For qualified prospects it builds one research prompt per batch of ten for Claude or ChatGPT, which leaves out contact fields and redacts contact details from free text. It then validates the JSON reply, rejecting malformed or unmatched results and flagging claims, such as funding amounts, that weren't in the source data. Finally it generates personalized emails (AI-assisted or template-based) and creates Gmail drafts only after explicit approval.

**Engineering highlights.**
- Narrow permissions: Gmail's compose scope instead of full mailbox access; the code only creates drafts, with dry run as the default.
- An explicit state machine that also guards manual edits in the sheet.
- Idempotent, resumable batch processing designed around Apps Script's execution limits.
- Replaceable adapters for Apollo, LLM and Gmail integrations.
- 110 automated tests against strict fakes of Google's services, run in CI.

**Stack.** Google Apps Script (V8 JavaScript), Google Sheets, Gmail API (advanced service), HTML Service, Node.js test harness, GitHub Actions.

*A new portfolio implementation inspired by a workflow from a previous role. All demo data is synthetic.*

## Résumé bullets (pick 2–3)
- Built an AI-assisted prospecting and outreach platform on Google Sheets/Apps Script that imports, de-duplicates and scores leads against a configurable ICP, then generates personalized emails and Gmail drafts behind human approval, with no paid services.
- Designed validation for LLM output (schema checks, ID/batch reconciliation, unsupported-claim detection, automatic template fallback), treating AI responses as untrusted input.
- Engineered idempotent, resumable batch processing within Apps Script's 6-minute limit, with document locking, a state machine and narrowly scoped OAuth permissions. Covered by 110 automated tests in CI using custom fakes of Google services.

## Interview talking points
1. **Why not GmailApp?** It needs full mailbox scope. I traded automatic reply detection for least privilege, and documented how to add it as an opt-in.
2. **How do you trust the AI?** I don't, by default. It never gets the contact fields, free text is redacted, it must separate verified facts from inferences, and its output is schema-validated, matched to known IDs and scanned with heuristics for unsupported claims. Flagged drafts fall back to a template, and a human approves everything.
3. **What happens if the script dies halfway?** Sheet steps are idempotent: raw rows are marked once processed and pipeline rows are written before source rows are marked, so re-running continues without duplicates. Gmail is the hard part, because there's no transaction across Gmail and Sheets. Before each API call I write and flush an `UNCERTAIN` marker; if the outcome is unknown, the row is held for a human to check Gmail rather than retried. I chose "possibly needs a manual check" over "possibly sends a duplicate".
4. **How did you test Apps Script code?** I ran the same `.gs` files in Node against strict fakes that throw where Google would, tested file load order and ran the full workflow in CI. I also kept an in-sheet test suite for validating in the real environment.
5. **What would you build next?** The Apollo and LLM API adapters (the interfaces already exist), then threaded follow-ups and opt-in reply detection.
6. **What did an outside review find?** An independent review found eight issues, including a documented `insertCheckboxes()` side effect my mocks didn't model and the Gmail/Sheets transaction gap. I fixed them, added a regression test for each, checked each test fails when its fix is reverted, and toned down claims the code couldn't back up.

## Suggested screenshots
See the table in [DEMO_VIDEO.md](DEMO_VIDEO.md#screenshots-for-the-readme--portfolio). For a portfolio card, the Dashboard and the AI-import results dialog are the most telling.
