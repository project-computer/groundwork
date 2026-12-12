-- P0 scope reset (patients / visits / settings). The document shape lives in
-- clinic_state (0003); every normalized table from the 0001 era and the
-- sidecar's sync_meta (0004, deleted module) has no readers and is dropped.
-- Appends only — never rewrites an applied migration.
DROP TABLE IF EXISTS payments;
DROP TABLE IF EXISTS visit_items;
DROP TABLE IF EXISTS products_services;
DROP TABLE IF EXISTS visits;
DROP TABLE IF EXISTS pets;
DROP TABLE IF EXISTS owners;
DROP TABLE IF EXISTS sync_meta;
