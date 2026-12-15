import { describe, expect, it } from '@jest/globals'
import { createEmptyPharmacyState } from '@clinic-core/domain/pharmacy-document'
import { pharmacySyncAdapter, toPharmacyEnvelope } from '../pharmacy-adapter'

describe('pharmacy envelope adapter', () => {
  it('wraps the pharmacy document in a clinic-shaped envelope under its own tenant id', () => {
    const doc = createEmptyPharmacyState()
    const envelope = toPharmacyEnvelope(doc)
    expect(envelope.clinic.id).toBe(doc.pharmacy.id)
    expect(envelope.pharmacy.pharmacy.id).toBe(doc.pharmacy.id)
    expect(envelope.patients).toEqual([])
    expect(envelope.audit).toEqual(doc.audit)
  })

  it('describes the tenant and reads its own payload back', () => {
    const doc = createEmptyPharmacyState()
    const described = pharmacySyncAdapter.describe(doc)
    expect(described.id).toBe(doc.pharmacy.id)
    expect(described.empty).toBe(true)
    const roundTripped = pharmacySyncAdapter.read(JSON.parse(JSON.stringify(described.payload)) as unknown)
    expect(roundTripped?.pharmacy.id).toBe(doc.pharmacy.id)
  })
})
