import { openDatabaseSync, type SQLiteDatabase } from 'expo-sqlite'

/**
 * Mobile document persistence (ADR-0042): the same whole-document model as
 * desktop SQLite — one JSON row per document (`clinic_state` /
 * `pharmacy_state`) — in Expo SQLite with WAL. Migrations are append-only
 * and applied in order, mirroring the desktop discipline; the only table
 * that exists in v1 is the document store itself.
 */

export const DOCUMENT_TABLES = ['clinic_state', 'pharmacy_state'] as const
export type DocumentTable = (typeof DOCUMENT_TABLES)[number]

interface Migration {
  version: number
  sql: string
}

const MIGRATIONS: readonly Migration[] = [
  {
    version: 1,
    sql: `
      CREATE TABLE IF NOT EXISTS clinic_state (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        content TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS pharmacy_state (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        content TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `,
  },
]

let db: SQLiteDatabase | null = null

const openDb = (): SQLiteDatabase => {
  if (db) return db
  const database = openDatabaseSync('vetcare-mobile.db')
  database.execSync('PRAGMA journal_mode = WAL;')
  const version = (database.getFirstSync<{ user_version: number }>('PRAGMA user_version'))?.user_version ?? 0
  for (const migration of MIGRATIONS) {
    if (migration.version <= version) continue
    database.withTransactionSync(() => {
      database.execSync(migration.sql)
      database.execSync(`PRAGMA user_version = ${migration.version};`)
    })
  }
  db = database
  return db
}

const tableOf = (table: DocumentTable): DocumentTable => {
  if (!(DOCUMENT_TABLES as readonly string[]).includes(table)) throw new Error(`unknown document table: ${table}`)
  return table
}

export const loadDocument = (table: DocumentTable): unknown | null => {
  try {
    const row = openDb().getFirstSync<{ content: string }>(`SELECT content FROM ${tableOf(table)} WHERE id = 1`)
    return row ? (JSON.parse(row.content) as unknown) : null
  } catch {
    return null
  }
}

/** One upsert transaction — the document is the transaction boundary. */
export const saveDocument = (table: DocumentTable, document: unknown): void => {
  const database = openDb()
  const content = JSON.stringify(document)
  database.withTransactionSync(() => {
    database.runSync(
      `INSERT OR REPLACE INTO ${tableOf(table)} (id, content, updated_at) VALUES (1, ?, datetime('now'))`,
      [content],
    )
  })
}
