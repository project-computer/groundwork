-- The pharmacy document (ADR 0031/0032): a separate JSON document from the
-- clinic's, owned by the standalone pharmacy POS. Same single-row,
-- atomically-written pattern as clinic_state.
CREATE TABLE IF NOT EXISTS pharmacy_state (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    content TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
