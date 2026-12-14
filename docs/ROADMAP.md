# Roadmap and future integrations

v1 is intentionally free and manual at the account boundaries. The integration points are already isolated, so each item below adds an adapter rather than rewriting the system.

## 1. Apollo API as a prospect source

**Where:** `ApolloApiSource_` in `src/ProspectSource.gs` (currently throws "not implemented").

```js
function ApolloApiSource_() { this.name = 'apollo_api'; this.pending = []; }

ApolloApiSource_.prototype.readPending = function (ss, cfg) {
  const key = PropertiesService.getScriptProperties().getProperty('APOLLO_API_KEY'); // never in the sheet
  if (!key) throw new UserError('Set APOLLO_API_KEY in Project Settings > Script properties.');
  const props = PropertiesService.getDocumentProperties();
  const page = Number(props.getProperty('APOLLO_NEXT_PAGE') || 1);
  const res = UrlFetchApp.fetch(APOLLO_SEARCH_URL /* see Apollo's API docs */, {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { 'X-Api-Key': key },
    payload: JSON.stringify({ page: page, per_page: 25 /* + ICP filters from cfg */ }),
  });
  if (res.getResponseCode() !== 200) throw new Error('Apollo ' + res.getResponseCode() + ': ' + res.getContentText().slice(0, 200));
  const people = JSON.parse(res.getContentText()).people || [];
  this.nextPage = page + 1;
  return { items: people.map(function (p, i) {
    return { ref: 'apollo:' + p.id, fields: {
      companyName: p.organization && p.organization.name, website: p.organization && p.organization.website_url,
      industry: p.organization && p.organization.industry, /* ...map remaining CANONICAL_FIELDS... */
      firstName: p.first_name, lastName: p.last_name, contactTitle: p.title, contactEmail: p.email,
      source: 'Apollo API', dataOrigin: 'Real' } };
  }), unmappedHeaders: [], mappedHeaders: {} };
};
ApolloApiSource_.prototype.markResult = function () {};          // de-dup already prevents re-import
ApolloApiSource_.prototype.commit = function () {
  PropertiesService.getDocumentProperties().setProperty('APOLLO_NEXT_PAGE', String(this.nextPage));
  return 0;
};
```

Field names are illustrative. Confirm endpoints, fields, credit usage and rate limits in Apollo's current API documentation and your plan's terms. Required changes elsewhere: **none**. Ingestion, de-duplication and qualification consume the same canonical fields. New scope: `script.external_request`.

## 2. LLM API as the enrichment provider

**Where:** `LlmApiProvider_` in `src/AiEnrichment.gs`.

```js
LlmApiProvider_.prototype.requestEnrichment = function (batch) {
  const key = PropertiesService.getScriptProperties().getProperty('LLM_API_KEY');
  const res = UrlFetchApp.fetch(LLM_ENDPOINT, {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { /* provider-specific auth headers using key */ },
    payload: JSON.stringify({ /* model, max tokens, messages: [{ role: 'user', content: batch.prompt }] */ }),
  });
  if (res.getResponseCode() !== 200) throw new Error('LLM API ' + res.getResponseCode());
  return { mode: 'sync', responseText: extractText(JSON.parse(res.getContentText())) };
};
```

Then in `generateAiBatch_`, when `request.mode === 'sync'`, call `importAiResults_(ss, request.responseText)` directly. The same parse → validate → reconcile → flag path applies, so API output gets exactly the same scrutiny as pasted output. Recommended additions: a time-driven trigger that processes one batch per run, retry with exponential backoff on 429/5xx, a per-day cost cap in Config, and a provider-native structured-output/JSON mode where available.

## 3. Other enhancements

| Enhancement | Notes | Trade-off |
|---|---|---|
| Time-driven follow-up refresh | `ScriptApp.newTrigger('refreshFollowUpsTrigger').timeBased().everyDays(1)` | Needs `script.scriptapp` scope |
| Threaded follow-ups | Store `threadId`; build `In-Reply-To`/`References` headers from the sent message | Needs read access to the sent message (`gmail.readonly` or `gmail.modify`) |
| Reply detection | Search threads for replies; auto-move to *Replied* | Needs inbox read scope; make it opt-in |
| Owner / assignment column | Multi-user teams; filter views per owner | UI complexity |
| A/B subject lines | Template variants + outcome tracking | Needs real volumes to be meaningful |
| Enrichment cache | Hash of company fields → reuse AI results across re-imports | Cache invalidation |
| Looker Studio | Point at Pipeline + Run History | None. Native connector |
| Packaging as an Editor Add-on | Marketplace listing | OAuth verification for restricted Gmail scopes |
| CRM sync (HubSpot/Pipedrive free tiers) | Third adapter after Draft Created | API keys, field mapping |

## Known limitations (v1)

- Sends, replies and conversions are recorded manually.
- Follow-up drafts aren't threaded.
- The unsupported-claim detector is heuristic (numbers, years, money, funding words, congratulations, "recent X"). It can't verify qualitative claims, which is why every email is human-approved.
- Simple `onEdit` guard validates single-cell Status edits only. Multi-cell pastes keep their values (with a warning), but can't produce drafts because they carry no approval record.
- An unknown Gmail outcome needs manual reconciliation. Possible later improvement: look up drafts by a hidden header to resolve it automatically (`gmail.compose` permits reading drafts).
- Only changed cells are written; a user editing the very same cell during a run can still lose that edit.
- Free-text redaction covers email addresses, phone numbers and the prospect's contact name only.
- Gmail API and Apps Script quotas apply. Defaults (25 drafts/run, 270 s budget) stay well inside them.
- Dry run makes no Gmail calls, but it writes previews (recipient, subject, body excerpt) to *Logs* and *Run History*.
- Google Sheets may convert values such as `11-50` into dates when pasted. Format the column as plain text first. ProspectFlow flags these.
