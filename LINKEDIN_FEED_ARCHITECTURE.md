# LinkedIn Feed Intelligence Architecture

The adapter keeps Jobs and authenticated rendered LinkedIn discovery as independent channels. The browser boundary supplies visible post/job cards only; normalization, deduplication and trust scoring remain local and share no cookies, tokens or profile data.

Channels: `JOBS`, `POSTS_SEARCH`, `FEED`, `COMPANY_POSTS`, `EXECUTIVE_SEARCH_POSTS`, `REPOSTS_COMMENTS`, `REACTIONS`. Each result carries `discoveryChannel`, `originalPostUrl`, `sourcePostId`, timestamps, content type, provenance and related vacancy keys. A feed item never receives a synthetic Vacancy ID.

Pipeline: bounded rendered capture -> evidence-preserving parse -> content classification -> author/company relationship checks -> official/careers/job cross-check -> trust scoring -> dedupe by normalized role/company/location. Comments and reactions are sampled only when attached to an already relevant post; they are signals, never proof.

The existing Jobs CLI remains unchanged. Feed processing is an additive module at `.agents/skills/linkedin-search/cli/src/feed/model.ts`.
