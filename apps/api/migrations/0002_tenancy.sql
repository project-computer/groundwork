-- Multi-tenancy and per-device authentication.
--
-- Every clinical table gains a `clinic_id`; every API query is scoped by it.
-- The change log gives `GET /v1/sync/pull` a strictly increasing per-clinic
-- sequence cursor. Existing single-clinic data is backfilled into a fixed
-- legacy clinic so upgrades do not lose records.

CREATE TABLE clinics (
    id UUID PRIMARY KEY,
    name TEXT NOT NULL,
    enrolment_token_hash TEXT NOT NULL,
    enrolment_created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    enrolment_rotated_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE devices (
    id UUID PRIMARY KEY,
    clinic_id UUID NOT NULL REFERENCES clinics(id),
    name TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    enrolled_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    revoked_at TIMESTAMPTZ
);

CREATE INDEX devices_clinic_id_idx ON devices (clinic_id);

-- Backfill a legacy clinic only when there is existing clinic data.
INSERT INTO clinics (id, name, enrolment_token_hash)
SELECT '00000000-0000-0000-0000-000000000001', 'Legacy clinic', ''
WHERE EXISTS (SELECT 1 FROM clients)
   OR EXISTS (SELECT 1 FROM patients)
   OR EXISTS (SELECT 1 FROM visits);

-- Add nullable clinic_id, backfill existing rows, then enforce NOT NULL.
ALTER TABLE clients ADD COLUMN clinic_id UUID REFERENCES clinics(id);
ALTER TABLE patients ADD COLUMN clinic_id UUID REFERENCES clinics(id);
ALTER TABLE visits ADD COLUMN clinic_id UUID REFERENCES clinics(id);
ALTER TABLE visit_treatments ADD COLUMN clinic_id UUID REFERENCES clinics(id);
ALTER TABLE visit_prescriptions ADD COLUMN clinic_id UUID REFERENCES clinics(id);
ALTER TABLE visit_attachments ADD COLUMN clinic_id UUID REFERENCES clinics(id);
ALTER TABLE visit_amendments ADD COLUMN clinic_id UUID REFERENCES clinics(id);
ALTER TABLE processed_mutations ADD COLUMN clinic_id UUID REFERENCES clinics(id);

UPDATE clients SET clinic_id = '00000000-0000-0000-0000-000000000001' WHERE clinic_id IS NULL;
UPDATE patients SET clinic_id = '00000000-0000-0000-0000-000000000001' WHERE clinic_id IS NULL;
UPDATE visits SET clinic_id = '00000000-0000-0000-0000-000000000001' WHERE clinic_id IS NULL;
UPDATE visit_treatments SET clinic_id = '00000000-0000-0000-0000-000000000001' WHERE clinic_id IS NULL;
UPDATE visit_prescriptions SET clinic_id = '00000000-0000-0000-0000-000000000001' WHERE clinic_id IS NULL;
UPDATE visit_attachments SET clinic_id = '00000000-0000-0000-0000-000000000001' WHERE clinic_id IS NULL;
UPDATE visit_amendments SET clinic_id = '00000000-0000-0000-0000-000000000001' WHERE clinic_id IS NULL;
UPDATE processed_mutations SET clinic_id = '00000000-0000-0000-0000-000000000001' WHERE clinic_id IS NULL;

ALTER TABLE clients ALTER COLUMN clinic_id SET NOT NULL;
ALTER TABLE patients ALTER COLUMN clinic_id SET NOT NULL;
ALTER TABLE visits ALTER COLUMN clinic_id SET NOT NULL;
ALTER TABLE visit_treatments ALTER COLUMN clinic_id SET NOT NULL;
ALTER TABLE visit_prescriptions ALTER COLUMN clinic_id SET NOT NULL;
ALTER TABLE visit_attachments ALTER COLUMN clinic_id SET NOT NULL;
ALTER TABLE visit_amendments ALTER COLUMN clinic_id SET NOT NULL;
ALTER TABLE processed_mutations ALTER COLUMN clinic_id SET NOT NULL;

CREATE INDEX clients_clinic_id_idx ON clients (clinic_id);
CREATE INDEX patients_clinic_id_idx ON patients (clinic_id);
CREATE INDEX visits_clinic_updated_idx ON visits (clinic_id, updated_at DESC);
CREATE INDEX visit_treatments_clinic_id_idx ON visit_treatments (clinic_id);
CREATE INDEX visit_prescriptions_clinic_id_idx ON visit_prescriptions (clinic_id);
CREATE INDEX visit_attachments_clinic_id_idx ON visit_attachments (clinic_id);
CREATE INDEX visit_amendments_clinic_id_idx ON visit_amendments (clinic_id);

-- Outbox deduplication is per clinic: two clinics may use the same
-- client-generated mutation UUID without colliding.
ALTER TABLE processed_mutations DROP CONSTRAINT processed_mutations_pkey;
ALTER TABLE processed_mutations ADD PRIMARY KEY (clinic_id, mutation_id);
DROP INDEX processed_mutations_processed_at_idx;

-- Verified object size once `media/confirm` has HEADed the object.
ALTER TABLE visit_attachments ADD COLUMN byte_size BIGINT;

-- Per-clinic sequence change feed consumed by sync pull.
CREATE TABLE change_log (
    seq BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    clinic_id UUID NOT NULL REFERENCES clinics(id),
    entity_type TEXT NOT NULL,
    entity_id UUID NOT NULL,
    device_id UUID REFERENCES devices(id),
    changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX change_log_clinic_seq_idx ON change_log (clinic_id, seq);

-- Backfill existing entities so upgraded clients receive everything on their
-- first pull. Legacy change rows carry no device.
INSERT INTO change_log (clinic_id, entity_type, entity_id, changed_at)
SELECT clinic_id, 'client', id, updated_at FROM clients
UNION ALL
SELECT clinic_id, 'patient', id, updated_at FROM patients
UNION ALL
SELECT clinic_id, 'visit', id, updated_at FROM visits
UNION ALL
SELECT clinic_id, 'visit_treatment', id, updated_at FROM visit_treatments
UNION ALL
SELECT clinic_id, 'visit_prescription', id, updated_at FROM visit_prescriptions
UNION ALL
SELECT clinic_id, 'visit_attachment', id, updated_at FROM visit_attachments
UNION ALL
SELECT clinic_id, 'visit_amendment', id, created_at FROM visit_amendments;

-- Operator/device audit trail. Details must never include raw tokens.
CREATE TABLE audit_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    clinic_id UUID NOT NULL REFERENCES clinics(id),
    device_id UUID REFERENCES devices(id),
    actor TEXT NOT NULL,
    event TEXT NOT NULL,
    details JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX audit_events_clinic_created_idx ON audit_events (clinic_id, created_at);
