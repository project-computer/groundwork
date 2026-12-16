jest.mock('expo-sqlite', () => ({ openDatabaseSync: jest.fn() }))

import type { SQLiteDatabase } from 'expo-sqlite'
import { createEmptyClinicState, createEmptyPharmacyState } from '@groundwork/clinic-core'
import { createSqlitePersistence, createSqlitePharmacyPersistence, MOBILE_MIGRATIONS, runMigrations } from '../sqlite'

/**
 * #89 migration v1 → v2: a v1 database (clinic_state only) migrates once,
 * in order, recorded in mobile_migrations, and its clinic document stays
 * intact beside the new pharmacy_state table. The fake implements exactly
 * the SQL subset runMigrations + the two persistence ports issue, over
 * in-memory tables (device proof is the Phase 2 device gate, sqlite.ts).
 */

const createFakeDb = () => {
  const tables = new Set<string>()
  const versions: number[] = []
  const rows = new Map<string, string>()
  const db = {
    execSync: (sql: string): void => {
      for (const match of sql.matchAll(/CREATE TABLE IF NOT EXISTS (\w+)/g)) tables.add(match[1])
    },
    getFirstSync: (sql: string): unknown => {
      if (sql.startsWith('SELECT MAX(version)')) return { version: versions.length > 0 ? Math.max(...versions) : null }
      const match = sql.match(/SELECT content FROM (\w+) WHERE id = 1/)
      const content = match ? rows.get(match[1]) : undefined
      return content === undefined ? null : { content }
    },
    runSync: (sql: string, ...params: unknown[]): void => {
      if (sql.startsWith('INSERT INTO mobile_migrations')) {
        versions.push(Number(params[0]))
        return
      }
      const match = sql.match(/INSERT INTO (\w+) \(id, content\)/)
      if (match) rows.set(match[1], String(params[0]))
    },
  } as unknown as SQLiteDatabase
  return { db, tables, versions }
}

const clinicDocument = () => ({
  ...createEmptyClinicState(() => 'clinic-1'),
  clinic: { id: 'clinic-1', name: 'Baan Sathorn Animal Clinic', timezone: 'Asia/Bangkok', currency: 'THB', setupComplete: true },
})

const pharmacyDocument = () => ({
  ...createEmptyPharmacyState(),
  pharmacy: { id: 'pharmacy-1', name: 'Baan Sathorn Pharmacy', timezone: 'Asia/Bangkok', currency: 'THB', setupComplete: true },
})

describe('mobile SQLite migrations (#89)', () => {
  it('applies v1 then v2 in order on a fresh database', () => {
    const fake = createFakeDb()
    runMigrations(fake.db)
    expect(fake.versions).toEqual([1, 2])
    expect(fake.tables.has('clinic_state')).toBe(true)
    expect(fake.tables.has('pharmacy_state')).toBe(true)
  })

  it('migrates a v1 database to v2 once, keeping the clinic document intact', async () => {
    const fake = createFakeDb()
    // A v1 database as shipped: v1 SQL applied and recorded, clinic row present.
    fake.db.execSync('CREATE TABLE IF NOT EXISTS mobile_migrations (version INTEGER PRIMARY KEY)')
    fake.db.execSync(MOBILE_MIGRATIONS[0].sql)
    fake.db.runSync('INSERT INTO mobile_migrations (version) VALUES (?)', 1)
    const clinic = createSqlitePersistence(fake.db)
    await clinic.save(clinicDocument())

    runMigrations(fake.db)

    expect(fake.versions).toEqual([1, 2])
    expect(fake.tables.has('pharmacy_state')).toBe(true)
    const loadedClinic = await clinic.load()
    expect(loadedClinic?.clinic.id).toBe('clinic-1')
    expect(loadedClinic?.clinic.name).toBe('Baan Sathorn Animal Clinic')

    // The pharmacy port round-trips its own row without disturbing the clinic one.
    const pharmacy = createSqlitePharmacyPersistence(fake.db)
    expect(await pharmacy.load()).toBeNull()
    await pharmacy.save(pharmacyDocument())
    expect((await pharmacy.load())?.pharmacy.id).toBe('pharmacy-1')
    expect((await clinic.load())?.clinic.name).toBe('Baan Sathorn Animal Clinic')

    // Re-running applies nothing twice and records nothing twice.
    runMigrations(fake.db)
    expect(fake.versions).toEqual([1, 2])
    expect((await clinic.load())?.clinic.name).toBe('Baan Sathorn Animal Clinic')
  })
})
