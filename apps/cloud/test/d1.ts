/**
 * A D1Database over Node's built-in SQLite (`node:sqlite`), so the Worker's
 * store and routes are tested against a real SQL engine with no dependency
 * and no network. Only the members `apps/cloud` uses are implemented.
 */
import type { DatabaseSync } from 'node:sqlite'
import type { D1Database, D1PreparedStatement, D1Result } from '../src/env.ts'

export const createTestD1 = (db: DatabaseSync): D1Database => {
  const prepare = (query: string): D1PreparedStatement => {
    let values: unknown[] = []
    const statement: D1PreparedStatement = {
      bind: (...next) => {
        values = next
        return statement
      },
      first: async <T>(column?: string) => {
        const row = db.prepare(query).get(...(values as never[])) as Record<string, unknown> | undefined
        if (!row) return null
        return (column ? row[column] : row) as T
      },
      all: async <T>() => ({
        success: true,
        results: db.prepare(query).all(...(values as never[])) as unknown as T[],
        meta: {},
      }),
      run: async () => {
        const info = db.prepare(query).run(...(values as never[]))
        return { success: true, meta: { changes: Number(info.changes) } }
      },
    }
    return statement
  }

  return {
    prepare,
    batch: async <T>(statements: D1PreparedStatement[]) => {
      db.exec('BEGIN')
      const results: D1Result<T>[] = []
      try {
        for (const statement of statements) {
          // Sequential on purpose: the batch is one transaction, in order.
          // oxlint-disable-next-line no-await-in-loop
          results.push((await statement.run()) as D1Result<T>)
        }
        db.exec('COMMIT')
        return results
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
    },
    exec: async (query: string) => {
      db.exec(query)
    },
  }
}
