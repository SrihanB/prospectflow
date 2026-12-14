# Design review: architecture critique and MVP scope

Written before implementation, as requested: a critical look at the proposed architecture, what changed, and why.

## What was sound in the original proposal

- Google Sheets + Apps Script is a good fit for this problem: it's free, already has auth, a UI and Gmail, and non-developers can operate it.
- Separating sourcing, qualification, enrichment, outreach, drafts and tracking maps well onto modules.
- Using prospect IDs instead of contact details in AI prompts is the right privacy instinct.
- Drafts-only with explicit approval is the right safety posture.

## Changes made, and the reasoning

| # | Proposal | Change | Why |
|---|---|---|---|
| 1 | "Use built-in Gmail functionality" (implies `GmailApp`) | Gmail **advanced service** with `gmail.compose`; scopes pinned in the manifest | `GmailApp.createDraft` requires `https://mail.google.com/`: full read/delete access to the mailbox. Least privilege is a stronger engineering and interview story. Cost: no automatic reply detection. |
| 2 | Paste AI JSON into a sheet | **Dialog** with a text box and a *Copy* button | Multi-line JSON pasted into a cell splits across rows; copied cells gain quotes. This is the one place a dialog is clearly better than a tab. |
| 3 | "Generate unique prospect identifiers" | **Sequential** `P-0001` IDs; de-duplication by separate keys | Models copy short IDs reliably; hashes invite transcription errors. Identity (who is a duplicate) is separate from the identifier. |
| 4 | 14 statuses, all settable | Same 14, but governed by an **explicit state machine**; *Draft Created* and *Follow-Up Due* are automation-only | A status a user can type by hand is a status that can be wrong. *Follow-Up Due* is derived from dates. |
| 5 | Rates from status counts | Funnel counted from **timestamps** ("ever reached") | A *Converted* prospect is no longer *Qualified* by status but must count as qualified. |
| 6 | Status dropdown + menu actions | `onEdit` guard runs the **same rules** as the menu | Otherwise the dropdown becomes a way around every safeguard. |
| 7 | "AI must not invent facts" (prompt rule) | Prompt rule **plus** a verifier: `verified_facts` vs `inferred_points`, unsupported-claim detector, auto-fallback to template | Prompt instructions reduce hallucinations but don't eliminate them. The importer has to check. |
| 8 | Dry-run default | Dry-run default **plus** synthetic-data guard, confirmation bound to the exact plan, approval fingerprint, batch cap, per-stage idempotency with a write-ahead marker | Defense in depth: several independent safeguards have to fail before a wrong draft appears. |
| 9 | Dashboard formulas | Values computed in script on refresh, from one **tested** function | A single source of truth with unit tests, and a "data scope" filter that applies consistently. |

## Risks identified (and mitigations)

| Risk | Mitigation |
|---|---|
| 6-minute execution limit | Bulk reads, block writes, time budget with clean stop + resumable idempotent runs, draft batch cap |
| Concurrent runs (double-click, two users) | Document lock around every mutating action |
| Truncated/chatty AI output | Tolerant JSON extraction, clear error messages, partial-batch tracking, safe re-import |
| AI invents facts | Fact/inference separation, claim heuristics, human approval, template fallback |
| Users editing the sheet | Header-based column lookup (reorder-safe), preserved user columns, validated dropdown, formula-injection guard |
| Sheets auto-formatting (e.g. `11-50` → date) | Detected and flagged with a fix-it message; setup tells users to paste as plain text |
| File load order in Apps Script | No cross-file top-level dependencies; tested by loading files in reverse order |
| Demo data leaking into real outreach | Reserved `.example` domains, Data Origin column, live-draft block, demo refuses to run in sheets with real data |

## Deliberately cut (unnecessary complexity for v1)

- **Website scraping**: out of scope by request; also fragile and a terms-of-service risk.
- **Reply detection**: requires inbox read scope (conflicts with #1).
- **Threaded follow-ups**: requires reading the original message; follow-ups are new drafts with a `Re:` subject.
- **Time-driven triggers**: add an extra scope and background behaviour that's harder to reason about; follow-up refresh is a menu action. Listed in the roadmap.
- **Sidebars / custom web app UI**: menus + three dialogs cover the workflow.

## MVP vs optional

| Essential (built) | Optional (roadmap) |
|---|---|
| Import, normalize, validate, dedupe, IDs | Apollo API source |
| Configurable ICP + explainable scoring | LLM API provider + scheduled enrichment |
| Batch AI prompt, JSON validation, matching, flags | Threaded follow-ups, reply detection (opt-in scope) |
| Template + AI outreach, linting | A/B subject testing, per-segment templates UI |
| Approval, dry-run/live drafts, duplicate prevention | Time-driven follow-up refresh |
| State machine, follow-ups, manual outcome tracking | Multi-user assignment / owner column |
| Dashboard, logs, run history | Looker Studio export |
| Synthetic demo, 110 tests, CI | Add-on packaging / Marketplace publication |

## What best demonstrates relevant skills to employers

1. **The safety and idempotency design**: narrow scopes, dry run, state machine with approval fingerprints, and a write-ahead marker that holds uncertain Gmail outcomes instead of retrying. This is what implementation and solutions roles worry about in production.
2. **Validating AI output**: treating LLM output as untrusted input (schema validation, matching, claim checks, fallback). This is increasingly central to automation work.
3. **Replaceable integration adapters**: shows you can design for an API you don't have yet.
4. **Testing a platform that's hard to test**: strict fakes of Apps Script services, load-order testing, and CI that keeps sample files in sync with the code.
5. **Honest measurement**: counts and timings from Run History; synthetic data labelled everywhere; no invented ROI.

## Post-review addendum

An independent review after v1.0.0 found eight issues, including two my original design missed outright: `insertCheckboxes()` resetting template switches (the mock didn't model Google's documented side effect), and the Gmail/Sheets transaction gap on an ambiguous API outcome. All are fixed with regression tests. See [CHANGELOG.md](../CHANGELOG.md) for each finding and how it was addressed.
