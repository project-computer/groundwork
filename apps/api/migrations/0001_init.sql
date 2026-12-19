-- Initial VetCare schema: clinic entities, visits, idempotent media and the
-- outbox deduplication log. Applied once by `sqlx::migrate!` on API startup.

-- Core Clinic Entities
CREATE TABLE clients (
    id UUID PRIMARY KEY,
    full_name TEXT NOT NULL,
    phone TEXT NOT NULL,
    email TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE patients (
    id UUID PRIMARY KEY,
    client_id UUID NOT NULL REFERENCES clients(id),
    name TEXT NOT NULL,
    species TEXT NOT NULL,
    breed TEXT,
    sex TEXT,
    dob DATE,
    weight_kg NUMERIC(6,2),
    alerts_text TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Clinical Visits (Draft -> Finalized). `field_versions` records the client
-- timestamp of the last accepted write per field for field-level LWW merges.
CREATE TABLE visits (
    id UUID PRIMARY KEY,
    patient_id UUID NOT NULL REFERENCES patients(id),
    veterinarian_id UUID NOT NULL,
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'finalized')),
    cc TEXT NOT NULL DEFAULT '',
    hx TEXT NOT NULL DEFAULT '',
    pe_vitals JSONB NOT NULL DEFAULT '{}'::jsonb,
    pe_notes TEXT NOT NULL DEFAULT '',
    assessment TEXT NOT NULL DEFAULT '',
    plan TEXT NOT NULL DEFAULT '',
    follow_up_date DATE,
    finalized_at TIMESTAMPTZ,
    finalized_by UUID,
    version BIGINT NOT NULL DEFAULT 1,
    field_versions JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Structured Treatments & Prescriptions
CREATE TABLE visit_treatments (
    id UUID PRIMARY KEY,
    visit_id UUID NOT NULL REFERENCES visits(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    notes TEXT NOT NULL DEFAULT '',
    performed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE visit_prescriptions (
    id UUID PRIMARY KEY,
    visit_id UUID NOT NULL REFERENCES visits(id) ON DELETE CASCADE,
    medication TEXT NOT NULL,
    dose TEXT NOT NULL,
    route TEXT NOT NULL,
    frequency TEXT NOT NULL,
    duration TEXT NOT NULL,
    quantity TEXT NOT NULL,
    instructions TEXT NOT NULL DEFAULT '',
    deleted_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Idempotent Media Attachments (Photos & Audio)
CREATE TABLE visit_attachments (
    id UUID PRIMARY KEY, -- Client-generated UUID
    visit_id UUID NOT NULL REFERENCES visits(id),
    patient_id UUID NOT NULL REFERENCES patients(id),
    media_type TEXT NOT NULL CHECK (media_type IN ('photo', 'audio')),
    storage_key TEXT NOT NULL,
    caption TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT 'general',
    upload_status TEXT NOT NULL DEFAULT 'pending' CHECK (upload_status IN ('pending', 'uploaded', 'failed')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Append-Only Post-Finalization Amendments
CREATE TABLE visit_amendments (
    id UUID PRIMARY KEY,
    visit_id UUID NOT NULL REFERENCES visits(id),
    author_id UUID NOT NULL,
    reason TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Outbox Deduplication Log
CREATE TABLE processed_mutations (
    mutation_id UUID PRIMARY KEY,
    processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Pull cursor and attachment lookups.
CREATE INDEX visits_updated_at_idx ON visits (updated_at);
CREATE INDEX visit_treatments_visit_id_idx ON visit_treatments (visit_id);
CREATE INDEX visit_prescriptions_visit_id_idx ON visit_prescriptions (visit_id);
CREATE INDEX visit_attachments_visit_id_idx ON visit_attachments (visit_id);
CREATE INDEX visit_amendments_visit_id_idx ON visit_amendments (visit_id);
CREATE INDEX processed_mutations_processed_at_idx ON processed_mutations (processed_at);
