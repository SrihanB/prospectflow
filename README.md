# ProspectFlow

**AI-assisted startup prospecting and outreach automation, built entirely on Google Sheets + Apps Script, with no paid services.**

![tests](https://github.com/SrihanB/prospectflow/actions/workflows/test.yml/badge.svg)
&nbsp;110 automated tests · zero dependencies · verified in Google Apps Script · tested with ChatGPT · MIT

ProspectFlow turns a spreadsheet into a small sales-operations app. It imports a prospect list, removes duplicates, scores each company against a configurable ideal customer profile, has an AI research the qualified ones in a single batch, validates what the AI returns, writes personalized emails and creates Gmail **drafts** for human review. It never sends email on its own.

![ProspectFlow dashboard after the synthetic demo run in Google Sheets](docs/images/dashboard.png)

> **Context.** Inspired by manual startup outreach I did at Triton Trading Group (Apollo searches, research, personalized emails, tracking replies). This is an independent portfolio project: it was not built for or deployed at Triton Trading Group, and every record in the repository is synthetic.

## Highlights

- **End-to-end pipeline.** Apollo CSV → cleanup and de-duplication → explainable 0–100 fit scoring → batch AI research → personalized emails → Gmail drafts → follow-up tracking and a dashboard.
- **AI without API costs, with guardrails.** One prompt covers 10 prospects and works with Claude or ChatGPT. Replies are schema-validated, matched by ID and checked for invented facts; flagged drafts fall back to a template. Contact names and emails never go into the prompt.
- **Safe by design.** Dry run by default and never sends. Approval is tied to a fingerprint of the exact email, so an edited or bulk-pasted row can't be drafted. A write-ahead marker means a lost Gmail response never produces a duplicate draft.
- **Least privilege.** Three OAuth scopes: this spreadsheet only, Gmail compose, and UI. No inbox access. The code's only Gmail call is `drafts.create`, and a test enforces that.
- **Built for Apps Script's limits.** Bulk reads, writes of only the changed cells, a document lock, a time budget that stops before the 6-minute limit, and safe re-runs that never duplicate work.
- **Tested.** 110 automated tests run in Node against strict fakes of Google's services, in CI on every push. 68 of them also run inside the real Google Sheet.

## Verified with real Google services and a real AI

| Check | Result |
|---|---|
| In-sheet test suite, real Google Sheet | **68/68 passed** |
| Full demo: 28 messy raw rows | 23 imported, 3 duplicates caught, 1 invalid row rejected · 11 qualified · 10 emails · 11 drafts planned, **0 sent** · matched the Node tests exactly |
| Real AI round trip (ChatGPT, free, logged-out) | Reply pasted back unedited: **10 accepted, 0 rejected, 1 flagged**, the one company with no description, which ChatGPT itself rated low confidence |
| Processing errors after a clean run | 0 |

Live Gmail draft creation has been tested only against the fake so far; dry-run planning was verified in Google. Full results, timings and all screenshots: **[docs/RESULTS.md](docs/RESULTS.md)**.

<p align="center"><img src="docs/images/ai-import-chatgpt.png" alt="Import AI Results dialog after pasting ChatGPT's reply: 10 accepted (1 flagged for review), 0 rejected" width="640"></p>

## How it works

```mermaid
flowchart LR
  A[Apollo CSV export] --> B[Ingestion<br/>normalize · validate · dedupe]
  B --> C[Qualification<br/>rule-based ICP scoring]
  C --> D[AI prompt builder<br/>batch, no contact data]
  D -.copy/paste.-> E((Claude / ChatGPT))
  E -.JSON.-> F[AI importer<br/>validate · match · claim checks]
  C --> G[Outreach<br/>template or AI copy]
  F --> G
  G --> H{Human approval}
  H --> I[Gmail drafts]
  I --> J[Tracking + dashboard]
```

Each stage is a separate module with a pure, unit-tested core. The prospect source, AI provider and Gmail sit behind small adapters, so the manual copy-paste steps can later be swapped for the Apollo or an LLM API without touching validation, scoring or tracking. Design decisions and trade-offs: **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)**.

<details>
<summary><b>Screenshots</b>: explainable scoring, AI flags</summary>

**Every qualification decision is explained.**
![Pipeline with qualification scores and notes](docs/images/pipeline-qualification.png)

**Only AI results that need attention are flagged**, here an invented "$8M" funding claim and a low-confidence result.
![Pipeline AI columns with flags](docs/images/pipeline-ai.png)

More in [docs/RESULTS.md](docs/RESULTS.md#screenshots).

</details>

## Try it

All you need is a Google account. No API keys, nothing to buy.

1. Create a Google Sheet → **Extensions › Apps Script**.
2. Copy in every file from `src/` (or `clasp push`).
3. Reload → **ProspectFlow › Setup & Demo › Initialize Workspace** → authorize.
4. Run **Setup & Demo › Run Full Demo (dry run)**.

Full setup and daily use: **[docs/SETUP.md](docs/SETUP.md)**.

**Deliberately manual:** exporting from Apollo, one prompt copy-paste per batch, approving emails, pressing *Send* in Gmail, and recording replies. These are the points where human judgment or an account boundary belongs. See [known limitations](docs/ROADMAP.md#known-limitations-v1).

## Documentation

[Results & screenshots](docs/RESULTS.md) · [Architecture & design decisions](docs/ARCHITECTURE.md) · [Testing](docs/TESTING.md) · [Setup](docs/SETUP.md) · [Privacy & security](docs/PRIVACY_AND_SECURITY.md) · [Design review](docs/DESIGN_REVIEW.md) · [Roadmap & limitations](docs/ROADMAP.md) · [Troubleshooting](docs/TROUBLESHOOTING.md) · [Changelog](CHANGELOG.md)

## License

[MIT](LICENSE)
