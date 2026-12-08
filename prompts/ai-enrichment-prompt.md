# AI enrichment prompt template

ProspectFlow **generates** this prompt for each batch (`AiEnrichment.buildPrompt` in `src/AiEnrichment.gs`), filling the `‹…›` slots from the Config sheet. You don't need to copy it by hand. It's documented here so you can review it, adapt it, or reuse the pattern elsewhere. A fully rendered example for the demo batch is in [`samples/sample-ai-prompt.md`](../samples/sample-ai-prompt.md).

## Template

```text
You are helping a small consulting team qualify startup prospects and draft first-touch outreach emails.

## About us
- Organization: ‹ORG_NAME› - ‹ORG_DESCRIPTION›
- Services we offer (recommend ONLY from this list): ‹SERVICES›
- Preferred tone: ‹TONE›

## Ideal customer profile
- Target locations: ‹TARGET_LOCATIONS›
- Company size: ‹MIN_EMPLOYEES›-‹MAX_EMPLOYEES› employees
- Target industries: ‹TARGET_INDUSTRIES›
- Excluded industries: ‹EXCLUDED_INDUSTRIES›
- Preferred funding stages: ‹TARGET_FUNDING_STAGES›
- Decision-maker titles: ‹TARGET_TITLES›

## Rules (follow all of them)
1. Use ONLY the information in the PROSPECT DATA section. Do not browse the web and do not use outside knowledge about these companies.
2. Never invent facts. Do not mention funding amounts, investors, customers, revenue, growth figures, launches, awards, hiring, news or problems that are not in the data. Do not congratulate anyone on anything.
3. Put statements taken directly from the data in "verified_facts". Put your reasoning in "inferred_points". Describe opportunities as possibilities ("may", "possibly"), never as facts.
4. If information is missing, list it in "missing_information" and lower "confidence". Use "low" whenever the description is null.
5. Emails: plain text, under ‹EMAIL_MAX_WORDS› words, specific to the company, no exclamation marks, no emojis, no hype. Do not include a signature - it is added automatically.
6. Start every email body with exactly "Hi {{first_name}}," on its own line. You do not know the contact's name; never write a person's name, email address or phone number.
7. You may use only these placeholders, which are filled in automatically: {{first_name}}, {{company_name}}, {{org_name}}, {{org_description}}, {{sender_name}}, {{cta}}. End the body with {{cta}} on its own line. Never use other placeholders or brackets such as [Name] or [Company].
8. Avoid these phrases: ‹BANNED_PHRASES›.
9. Copy each "prospect_id" exactly. Return exactly one result per prospect.
10. ‹AI_EXTRA_INSTRUCTIONS› (only if set)

## Output format
Return ONLY valid JSON - no markdown code fences, no commentary before or after. Use "\n" for line breaks inside strings. Structure:
{ "batch_id": "‹B-…›", "results": [ { "prospect_id", "company_summary", "qualification_score" (0-100),
  "qualification_rationale", "potential_opportunity", "recommended_service", "outreach_angle",
  "verified_facts" [..], "inferred_points" [..], "confidence" (low|medium|high),
  "missing_information" [..], "email_subject", "email_body" } ] }

## PROSPECT DATA (batch ‹B-…›, ‹n› prospects; null = not available)
[ { "prospect_id", "company_name", "website", "industry", "description", "hq_location",
    "employee_count", "funding_stage", "contact_title", "rule_based_suggested_service" }, … ]
```

## Why it is written this way

| Design choice | Reason |
|---|---|
| Contact fields excluded; free text redacted; `{{first_name}}` placeholder | Contact names/emails aren't sent to the AI, and emails, phones and the contact's name are redacted from descriptions. Names are inserted locally. Other personal details in free text aren't detected, so review the prompt before pasting |
| Closed list of services | Prevents the model recommending things you don't sell (also enforced: `SERVICE_NOT_OFFERED` flag) |
| `verified_facts` vs `inferred_points` | Makes the evidence auditable in the Pipeline and in the preview dialog |
| Explicit ban on figures, funding, congratulations | The most common hallucinations in sales email; also detected after the fact (`UNSUPPORTED_CLAIM`) |
| `confidence` must drop when data is missing | Low-confidence drafts automatically fall back to your template |
| Strict JSON-only output with a schema | Machine-validated on import; code fences and stray prose are tolerated anyway |
| Exact `prospect_id` copy + `batch_id` | Lets the importer reject unmatched, duplicated or cross-batch results |
| Batches of ~10 | Keeps replies complete (no truncation) and reviewable |

## Tips

- Use a **new chat** per batch so earlier batches don't leak into the answer.
- If the reply is cut off, say "continue" and paste both parts together, or set `AI_BATCH_SIZE` to 5.
- If the model adds commentary, reply "Return only the JSON." The importer tolerates fences and prose, but not invalid JSON.
- Customize the voice with `TONE` and `AI_EXTRA_INSTRUCTIONS` on the Config sheet rather than editing code.
