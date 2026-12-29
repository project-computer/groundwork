-- Clinical-core entity sync (ADR-0049): align Owners, Patients, Visits and
-- Attachments with the web shapes and allow patient-level attachments.
--
-- Owners keep the historic `clients` table name; their optional postal
-- address is new. Patients gain the web clinical fields (MRN, microchip,
-- allergies, diagnoses, medical alerts). Visits gain structured diagnoses,
-- the opening timestamp and keep status/finalized_at already present from
-- 0001. Attachments may now belong to a Patient without a Visit (patient-level
-- documents), carry their MIME type and content hash, and accept PDFs.

ALTER TABLE clients ADD COLUMN address TEXT;

ALTER TABLE patients
    ADD COLUMN mrn TEXT NOT NULL DEFAULT '',
    ADD COLUMN microchip TEXT,
    ADD COLUMN allergies JSONB NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN diagnoses JSONB NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN medical_alerts JSONB NOT NULL DEFAULT '[]'::jsonb;

-- Carry the legacy free-text alert into the new string-array field.
UPDATE patients
SET medical_alerts = CASE
    WHEN alerts_text IS NULL OR btrim(alerts_text) = '' THEN '[]'::jsonb
    ELSE jsonb_build_array(alerts_text)
END;

ALTER TABLE visits
    ADD COLUMN diagnoses JSONB NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN opened_at TIMESTAMPTZ;

UPDATE visits SET opened_at = updated_at WHERE opened_at IS NULL;
ALTER TABLE visits ALTER COLUMN opened_at SET DEFAULT NOW();
ALTER TABLE visits ALTER COLUMN opened_at SET NOT NULL;

ALTER TABLE visit_attachments
    ALTER COLUMN visit_id DROP NOT NULL,
    ADD COLUMN mime_type TEXT NOT NULL DEFAULT '',
    ADD COLUMN content_hash TEXT;

ALTER TABLE visit_attachments DROP CONSTRAINT visit_attachments_media_type_check;
ALTER TABLE visit_attachments
    ADD CONSTRAINT visit_attachments_media_type_check
    CHECK (media_type IN ('photo', 'audio', 'document'));

CREATE INDEX patients_clinic_updated_idx ON patients (clinic_id, updated_at);
CREATE INDEX clients_clinic_updated_idx ON clients (clinic_id, updated_at);
CREATE INDEX visit_attachments_patient_idx ON visit_attachments (patient_id);
