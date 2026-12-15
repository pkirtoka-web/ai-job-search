# Semantic Extraction Architecture

1. **Replay/input** preserves the recovered record and full description.
2. **Deterministic extraction** derives text, explicit skills, language mentions, salary, date/employment fields, and URL identity. It records source URL and evidence snippets.
3. **Semantic enrichment boundary** classifies function/industry/seniority and functional relevance from the complete description. It is not Fit Score and does not calculate candidate eligibility.
4. **Validation** checks contradictions and emits `validationErrors`; incomplete but non-contradictory facts emit warnings.
5. **Serialization** writes UTF-8 JSON directly through Node.js and preserves legacy `description` as an alias of `descriptionText`.

Unknown is preferred over a confident guess. A record with validation errors must not be passed into Fit Score without an additional validation decision.

