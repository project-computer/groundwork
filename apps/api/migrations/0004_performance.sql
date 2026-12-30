-- Forward-only performance indexes for the hot API paths. All statements are
-- additive and idempotent (`IF NOT EXISTS`), so an operator who pre-created an
-- index manually does not break `vetcare-admin migrate`.

-- Device enrolment resolves a clinic by its hashed one-time enrolment token.
-- Legacy/empty hashes are excluded from the partial index.
CREATE INDEX IF NOT EXISTS clinics_enrolment_token_hash_idx
    ON clinics (enrolment_token_hash)
    WHERE enrolment_token_hash <> '';

-- Deduplication log retention/audit lookups by clinic and age.
CREATE INDEX IF NOT EXISTS processed_mutations_clinic_processed_idx
    ON processed_mutations (clinic_id, processed_at);

-- Pending media sweep (`sweep-pending-media`): DELETE rows by status and age.
-- Partial so uploaded attachments do not bloat the index.
CREATE INDEX IF NOT EXISTS visit_attachments_pending_updated_idx
    ON visit_attachments (updated_at)
    WHERE upload_status = 'pending';

-- Visit list filtered by status (`GET /v1/visits?status=draft`, the mobile
-- floor view): relies on clinic + status equality plus updated_at ordering.
-- The unfiltered list keeps using visits_clinic_updated_idx.
CREATE INDEX IF NOT EXISTS visits_clinic_status_updated_idx
    ON visits (clinic_id, status, updated_at DESC);

-- Note: trigram GIN indexes for patients.name / clients.full_name were
-- evaluated against PostgreSQL 18 with pg_trgm 1.6, but the current patient
-- list query ORs both ILIKE predicates across a join and orders by
-- updated_at DESC LIMIT 100, so the planner does not use either GIN index
-- (it keeps the backwards patients_clinic_updated_idx scan or a hash join).
-- The extension dependency and GIN write overhead were therefore skipped.
