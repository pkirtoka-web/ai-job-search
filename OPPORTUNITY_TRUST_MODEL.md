# Opportunity Trust Model

Trust is separate from Fit Score and is experimental. The score is the sum of supplied evidence, capped per component: vacancy confirmation 35, author relationship 25, company confirmation 20, content specificity 10, freshness 10. Missing evidence contributes zero; no inference fills gaps.

`VERIFIED` requires direct evidence of the opportunity (official careers page, official LinkedIn Job, or employer/agency source explicitly matching the role). `LIKELY` is a high score without that direct confirmation. `UNCONFIRMED` and `NEEDS_REVIEW` preserve leads. `REJECTED_RISK` is independent of score and is forced by payment/credential requests, impersonation or malware links.

Evidence, risk flags and verification status are stored separately from fit. A missing verification badge is neutral. Reactions, reposts, comments and author claims cannot alone prove a vacancy or authority.
