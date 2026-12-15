CREATE TABLE schema_migrations(version INTEGER PRIMARY KEY, appliedAt TEXT NOT NULL);

CREATE TABLE search_runs(runId TEXT PRIMARY KEY, startedAt TEXT, importedAt TEXT NOT NULL, kind TEXT NOT NULL, status TEXT NOT NULL, config TEXT NOT NULL, errors TEXT NOT NULL DEFAULT '[]');

CREATE TABLE vacancies(internalVacancyId TEXT PRIMARY KEY, identityKey TEXT UNIQUE NOT NULL, identityStatus TEXT NOT NULL, fingerprint TEXT NOT NULL, firstSeenAt TEXT, lastSeenAt TEXT, seenCount INTEGER NOT NULL DEFAULT 0, importedAt TEXT NOT NULL, payload TEXT NOT NULL);

CREATE TABLE vacancy_sources(sourceKey TEXT PRIMARY KEY, internalVacancyId TEXT NOT NULL REFERENCES vacancies, source TEXT NOT NULL, externalVacancyId TEXT, canonicalUrl TEXT, originalUrl TEXT, evidence TEXT NOT NULL);

CREATE INDEX source_external ON vacancy_sources(source,externalVacancyId);

CREATE INDEX source_url ON vacancy_sources(canonicalUrl);

CREATE TABLE vacancy_observations(runId TEXT NOT NULL REFERENCES search_runs, internalVacancyId TEXT NOT NULL REFERENCES vacancies, discoveryStatus TEXT NOT NULL, changeStatus TEXT NOT NULL, observedAt TEXT, source TEXT, query TEXT, payload TEXT NOT NULL, PRIMARY KEY(runId,internalVacancyId));

CREATE TABLE vacancy_versions(internalVacancyId TEXT NOT NULL REFERENCES vacancies, descriptionHash TEXT NOT NULL, descriptionRaw TEXT NOT NULL, observedAt TEXT, runId TEXT NOT NULL, PRIMARY KEY(internalVacancyId,descriptionHash));

CREATE TABLE vacancy_assessments(internalVacancyId TEXT NOT NULL REFERENCES vacancies, runId TEXT NOT NULL, assessmentHash TEXT NOT NULL, payload TEXT NOT NULL, PRIMARY KEY(internalVacancyId,runId,assessmentHash));

CREATE TABLE opportunity_leads(leadId TEXT NOT NULL, runId TEXT NOT NULL REFERENCES search_runs, payload TEXT NOT NULL, PRIMARY KEY(leadId,runId));

CREATE TABLE enrichment_queue(internalVacancyId TEXT PRIMARY KEY REFERENCES vacancies, status TEXT NOT NULL DEFAULT 'PENDING', attempts INTEGER NOT NULL DEFAULT 0, error TEXT);

CREATE TABLE identity_reviews(internalVacancyId TEXT NOT NULL, candidateId TEXT NOT NULL, reason TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'NEEDS_REVIEW', PRIMARY KEY(internalVacancyId,candidateId));

CREATE TABLE run_baseline(runId TEXT NOT NULL REFERENCES search_runs, internalVacancyId TEXT NOT NULL, PRIMARY KEY(runId,internalVacancyId));

CREATE TABLE baseline_state(runId TEXT NOT NULL,internalVacancyId TEXT NOT NULL,payload TEXT NOT NULL,PRIMARY KEY(runId,internalVacancyId));

CREATE TABLE discovery_evidence(runId TEXT NOT NULL,internalVacancyId TEXT NOT NULL,evidenceHash TEXT NOT NULL,query TEXT,source TEXT,evidence TEXT NOT NULL, PRIMARY KEY(runId,internalVacancyId,evidenceHash));