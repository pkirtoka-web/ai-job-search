# Search Quality Architecture

The quality gate is ordered as: query builder -> card pre-filter -> canonicalization -> bounded detail navigation -> layered extraction -> validation -> deduplication -> observability.

The role vocabulary is stored only in the canonical job-search queries document. It is not copied into a second business configuration. Cards use `MATCH`, `POSSIBLE_MATCH`, `REJECTED` and `UNKNOWN`; only `REJECTED` is excluded before detail navigation.

Every result carries `source`, `sourceId`, `vacancyKey`, `canonicalUrl`, `originalUrl` and `resolvedUrl`. Tracking parameters are removed only from the canonical URL. Regional hosts do not change an HH vacancy key.

Description extraction preserves `descriptionHtml` and derives `descriptionText` with paragraph, heading and list boundaries. Enrichment precedence is JSON-LD, structured DOM, deterministic text rules, then optional future LLM review. Salary remains a single explicit observed amount/range; conditional, bonus, option and future-payment language is retained as evidence and never merged into guaranteed compensation.

`lastObservability` reports query, pages, cards, sponsored exclusions, duplicate exclusions, irrelevant exclusions, details visited, returned vacancies, validation errors and duration.

