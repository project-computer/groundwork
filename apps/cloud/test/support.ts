import { DatabaseSync } from 'node:sqlite'
import type { D1Database } from '../src/env.ts'
import type { ClinicDocument } from '../src/sync/document.ts'
import { createTestD1 } from './d1.ts'

export const createDatabase = (): D1Database => createTestD1(new DatabaseSync(':memory:'))

/** The shape the clinic app pushes: the P0 core plus the clinic identity. */
export const clinicDocument = (
  id = 'clinic-1',
  name = 'Test Clinic',
): ClinicDocument => ({
  clinic: { id, name, timezone: 'Asia/Bangkok', currency: 'THB', setupComplete: true },
  owners: [],
  patients: [],
  appointments: [],
  visits: [],
  attachments: [],
  audit: [],
})
