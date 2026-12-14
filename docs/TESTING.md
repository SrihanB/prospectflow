# Testing

```bash
npm test            # 110 tests, ~1 s, no dependencies
npm run test:verbose
npm run samples     # regenerate samples/ (CI fails if they drift from the code)
```

Inside Google Sheets: **ProspectFlow › Setup & Demo › Run Validation Tests** runs the same 68 unit tests against in-memory fixtures (your data isn't touched) and writes a *Test Results* tab.

## How Apps Script code is tested in Node

`test/load-gas.js` concatenates every `src/*.gs` file into one script and runs it in a V8 context. Like Apps Script, it shares one global scope across files. `test/gas-mocks.js` provides **strict** fakes:

| Fake | Behaves like Apps Script by… |
|---|---|
| SpreadsheetApp / Sheet / Range | throwing on `setValues` shape mismatch, ranges outside the grid (new sheets are 1000×26), cells over 50,000 chars, `undefined`/object values; only real formatting method names exist (typos fail); **documented side effects**: `insertCheckboxes()` sets cells to `false`, `=` strings become formulas (`getValues` vs `getFormulas`), `'` forces text; `flush()` is recorded |
| Gmail advanced service | requiring `userId = 'me'` and base64url `raw`; decoding the MIME so tests can assert headers/body; injectable failures **before** creation and **after** creation (draft exists, response lost); a hook to inspect the sheet at call time |
| LockService | overridable to simulate a held lock; acquire/release recorded so flush-before-release can be asserted |
| HtmlService / Ui | capturing dialog HTML, alerts, prompts and menus |
| Utilities | `formatDate`, base64 / base64WebSafe |

> **Lesson from the review:** the first version of these fakes accepted the right method names but didn't reproduce Google's documented side effects, so `insertCheckboxes()` silently deactivating every template went unnoticed. Fakes now model documented behaviour, not just signatures.

**What this can't prove:** behaviour of Google's real services (quotas, authorization screens, rendering). Run *Run Full Demo* and *Run Validation Tests* once in your account.

## Test inventory

### Load order (1)
All source files load and initialize in **reverse** order. Apps Script doesn't guarantee file order, so no top-level code may depend on another file.

### Unit (68, `src/Tests.gs`)
| Suite | What is verified |
|---|---|
| Utils (5) | domain/company/email normalization, employee-count parsing, issue codes |
| Config (3) | defaults valid; invalid thresholds/modes/intervals reported; typed parsing |
| Ingestion (10) | header aliasing; demo counts; sequential IDs; exact, email-case and domain-variant duplicates; previously processed prospect; second contact at same company; invalid/incomplete records; **idempotent re-processing**; personal/excluded domains; location assembly |
| Qualification (7) | demo distribution; hard exclusions; blocking issues → review; unknown ≠ miss; inclusive thresholds; title normalization; service rules |
| StatusMachine (7) | automation-only states; protected states; approval preconditions; sent/follow-up scheduling and sequence end; draft discard; reply/convert side effects; draft stages |
| AI (10) | prompt has IDs + ICP and **no contact-field names/emails**; batch selection; fenced/prose JSON extraction; malformed/truncated/empty rejection; schema types/ranges/enums; claim detector; demo reconcile (accept/reject/flag); **idempotent re-import**; unknown/wrong batch & duplicate results; placeholder/contact-info/service flags |
| Outreach (8) | rendering + fallbacks + missing detection; template mode without AI (incl. spacing); service-specific template; AI mode local placeholder fill + signature; auto fallback on flags; linter; greeting fallback; hand-edits preserved |
| Drafts (5) | only Approved/Follow-Up Due, once per stage; invalid recipient, leftover placeholders, batch limit; synthetic live block; follow-up template + `Re:` subject; MIME header encoding + **header-injection** prevention |
| Dashboard (1) | timestamp funnel, rates, n/a denominators, scope filter |
| Workflow (1) | full in-memory pipeline → 11 planned drafts, none with placeholders |
| Regression (11) | strict booleans; origin normalization/rejection; pasted Approved never drafts; edits invalidate approval and re-approval re-validates; draft-time linting; uncertain-marker hold + reconciliation; follow-ups need a recorded send; plan fingerprint; prompt redaction; closing/replying/converting withdraws approval and blocks revived follow-ups; follow-up re-approval in place |

### Integration (41, `test/integration.test.js`)
Run the real orchestrators against the fake spreadsheet: workspace init idempotency and grid growth; refusal to overwrite reserved columns; config validation gate; import counts, raw preservation, **re-run imports nothing**; incremental imports; user columns preserved; qualification + idempotency; re-qualify after fixing an email; **time budget stop/resume**; **lock contention**; AI batch marking without PII; malformed → no changes, partial → complete batch, **repeat import skipped**; formula-injection guard; release pending AI; outreach generation + approval rules; **dry run makes zero Gmail calls** and logs 11 previews; live mode gates; live creation with **simulated API failure, retry and no duplicate drafts**; MIME decode; sent/follow-up/reply/convert lifecycle; **onEdit guard** revert + side effects; dashboard KPIs, synthetic banner, scope filter, chart de-duplication; logs/run history; full demo twice + reset; demo refuses real data; every menu handler exists and is public; dialog payload escaping and error alerts; **no send/external-call code paths and exactly three OAuth scopes in the manifest**; a **UI smoke test** that clicks every menu item on a demo workspace (including the in-sheet test run); a **replay of a real ChatGPT reply** (`samples/chatgpt-response-example.json`): 10 accepted, only the no-description record flagged, which falls back to template outreach.

**Audit regressions (9):** templates stay active after init/re-init (#1); create-then-lose-response is held and never duplicated, then reconciled via the dropdown (#2); marker is persisted and flushed before each Gmail call and flush precedes every lock release (#2); bulk-pasted Approved never drafts (#3); edited-after-approval copy blocked at draft time and re-approval (#6); blank/misspelled `DRY_RUN` stops actions (#4); plan changed after confirmation creates nothing (#5); user formulas and concurrent edits preserved (#7); contact details redacted from the prompt (#8); closed prospect + pasted Follow-Up Due plans nothing; changed follow-up recipient can be re-approved and drafted.

**Mutation check:** each fix was reverted in a scratch copy, one at a time, and at least one of these tests failed every time. See [CHANGELOG.md](../CHANGELOG.md).

## Synthetic dataset matrix (`src/DemoData.gs`, `samples/sample-prospects.csv`)

| Record | Exercises | Expected |
|---|---|---|
| BrightLoop, Fernway, Quillstack, Parcelwise, Tandem Pantry, Coralbyte, Ledgerly, Sprout & Sill, Gridnote, Northbeam | clean fits (Parcelwise: "VP *of* Marketing"; Ledgerly: "Remote") | Qualified → AI batch |
| Mapleforge Learning | fit but bootstrapped (score 85) | Qualified, left for next batch → template outreach |
| Northbeam Payments | **missing description** | Qualified; AI returns low confidence → template fallback |
| Kitebird | missing description + industry | Needs Review (borderline) |
| Orbital Thread, Pinecrest Supply | **missing contact info** | Needs Review (blocking) |
| Tidewater Labs | **invalid email** | Needs Review |
| Copperleaf AI | **invalid employee count** ("lots") | Needs Review |
| Solstice Wellness | weak fit | Needs Review (borderline) |
| Granite Peak, Brightside Agency, Meridian, Nimbus Kitchen | excluded industry / keyword / size | Disqualified |
| Halcyon Freight | no criteria match | Disqualified (score 0) |
| BrightLoop (again) | **exact duplicate** | Duplicate of P-0003 |
| Fernway Commerce Inc. | **duplicate** via upper-case email + `www`/path URL | Duplicate of P-0004 |
| Lumen Ledger | **previously processed** (earlier campaign, status Sent) | Duplicate of P-0001 |
| Quillstack (Ben Adler) | second contact, same company | Imported, `DUPLICATE_COMPANY`, Needs Review |
| (blank company) | **invalid record** | Rejected |
| repeated header row | second export pasted with header | Skipped |

Sample AI response (`samples/sample-ai-response.json`) deliberately includes: a **malformed field** (`"qualification_score": "very high"`), an **invented claim** ("$8M Series A"), a **low-confidence** result, and an **unknown prospect ID** (`P-0999`). `samples/sample-ai-response-malformed.txt` is a truncated reply.

## Measuring in Apps Script

*Run History* records, per action: duration (ms), records processed, succeeded, skipped, failed. The Dashboard summarizes these under *Automation activity (measured)*. Quote those numbers. Don't extrapolate them into hours saved.
