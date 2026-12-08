import { describe, expect, it } from 'vitest'
import { createEmptyPharmacyState, type PharmacyState } from '@/shared/domain/pharmacy-document'
import { pharmacySyncAdapter } from '../pharmacy-store'

/**
 * The pharmacy travels through the shared sync protocol in a clinic-shaped
 * envelope. These tests pin the envelope: the server sees a valid clinic
 * document, the pharmacy reads back exactly what it sent, and no clinic record
 * is ever inside it.
 */

const pharmacyState = (): PharmacyState => {
  const base = createEmptyPharmacyState()
  return {
    ...base,
    pharmacy: { ...base.pharmacy, id: 'ph-1', name: 'Baan Sathorn Pharmacy', setupComplete: true },
    suppliers: [{ id: 's-1', name: 'Vet Supply Co', version: 1 }],
    customers: [{ id: 'cu-1', name: 'Kanya', version: 1 }],
  }
}

describe('pharmacySyncAdapter', () => {
  it('describes the pharmacy as its own tenant', () => {
    const described = pharmacySyncAdapter.describe(pharmacyState())
    expect(described.id).toBe('ph-1')
    expect(described.name).toBe('Baan Sathorn Pharmacy')
    expect(described.empty).toBe(false)
  })

  it('is empty only when every collection is empty', () => {
    const base = createEmptyPharmacyState()
    expect(pharmacySyncAdapter.describe(base).empty).toBe(true)
    expect(pharmacySyncAdapter.describe({ ...base, suppliers: [{ id: 's-1', name: 'Vet Supply Co', version: 1 }] }).empty).toBe(false)
  })

  it('round-trips the pharmacy document through the envelope', () => {
    const original = pharmacyState()
    const payload = JSON.parse(JSON.stringify(pharmacySyncAdapter.describe(original).payload)) as Record<string, unknown>

    // The server validates it as a clinic document…
    expect(payload.clinic).toMatchObject({ id: 'ph-1', name: 'Baan Sathorn Pharmacy' })
    // …but it carries no clinic records: only the pharmacy is inside.
    expect(payload.owners).toEqual([])
    expect(payload.patients).toEqual([])
    expect(payload.visits).toEqual([])
    expect((payload.pharmacy as PharmacyState).suppliers).toEqual(original.suppliers)

    const read = pharmacySyncAdapter.read(payload)
    expect(read?.pharmacy.id).toBe('ph-1')
    expect(read?.suppliers).toEqual(original.suppliers)
    expect(read?.customers).toEqual(original.customers)
  })

  it('refuses a payload that is not a pharmacy document', () => {
    expect(pharmacySyncAdapter.read({ clinic: { id: 'x' } })).toBeNull()
    expect(pharmacySyncAdapter.read(null)).toBeNull()
    expect(pharmacySyncAdapter.read({ clinic: { id: 'x' }, owners: 'nope' })).toBeNull()
  })
})
