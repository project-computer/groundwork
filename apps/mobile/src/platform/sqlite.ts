import { openDatabaseSync, type SQLiteDatabase } from 'expo-sqlite'
import { parseClinicState, parsePharmacyState, type ClinicState, type PersistencePort, type PharmacyState } from '@groundwork/clinic-core'

/**
 * Expo SQLite document persistence (ADR-0042): the same single-row JSON
 * document model as desktop (`clinic_state`, id=1) in the app's private
 * SQLite file, WAL for durability. One reducer commit = one upsert; the
 * transaction boundary is the document, never per-entity tables.
 *
 * Migrations are append-only (repo rule): each entry runs once, in order,
 * recorded in mobile_migrations. Device durability/kill-mid-write proof is
 * the Phase 2 device gate (spike T0.5) — this layer is typechecked and its
 * logic unit-tested through the in-memory ports.
 */

export interface MobileMigration {
  version: number
  sql: string
}

export const MOBILE_MIGRATIONS: MobileMigration[] = [
  {
    version: 1,
    sql: `CREATE TABLE IF NOT EXISTS clinic_state (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      content TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS mobile_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );`,
  },
  {
    // v2 (#89): the pharmacy document's own single-row table, beside (never
    // replacing) clinic_state — a v1 database keeps its clinic document.
    version: 2,
    sql: `CREATE TABLE IF NOT EXISTS pharmacy_state (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      content TEXT NOT NULL
    );`,
  },
]

export const runMigrations = (db: SQLiteDatabase): void => {
  db.execSync('CREATE TABLE IF NOT EXISTS mobile_migrations (version INTEGER PRIMARY KEY)')
  const applied = db.getFirstSync<{ version: number | null }>('SELECT MAX(version) AS version FROM mobile_migrations')
  const current = applied?.version ?? 0
  for (const migration of MOBILE_MIGRATIONS) {
    if (migration.version <= current) continue
    db.execSync(migration.sql)
    db.runSync('INSERT INTO mobile_migrations (version) VALUES (?)', migration.version)
  }
}

export const openMobileDb = (): SQLiteDatabase => {
  const db = openDatabaseSync('vetcare.db')
  db.execSync('PRAGMA journal_mode = WAL;')
  runMigrations(db)
  return db
}

/** PersistencePort<ClinicState> over the single-row clinic_state table.
 * Loads go through the core fixture guard, so a corrupt row boots empty
 * instead of reaching the reducer (same rule as desktop persistence). */
export const createSqlitePersistence = (db: SQLiteDatabase): PersistencePort<ClinicState> => ({
  load: async () => {
    const row = db.getFirstSync<{ content: string }>('SELECT content FROM clinic_state WHERE id = 1')
    if (!row) return null
    try {
      return parseClinicState(JSON.parse(row.content))
    } catch {
      return null
    }
  },
  save: async (document) => {
    db.runSync(
      'INSERT INTO clinic_state (id, content) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET content = excluded.content',
      JSON.stringify(document),
    )
  },
})

/** PersistencePort<PharmacyState> over the v2 pharmacy_state table — the
 * clinic port's twin over its own row (desktop parity: two documents, two
 * tables, independently backed up/synced/reset). */
export const createSqlitePharmacyPersistence = (db: SQLiteDatabase): PersistencePort<PharmacyState> => ({
  load: async () => {
    const row = db.getFirstSync<{ content: string }>('SELECT content FROM pharmacy_state WHERE id = 1')
    if (!row) return null
    try {
      return parsePharmacyState(JSON.parse(row.content))
    } catch {
      return null
    }
  },
  save: async (document) => {
    db.runSync(
      'INSERT INTO pharmacy_state (id, content) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET content = excluded.content',
      JSON.stringify(document),
    )
  },
})
