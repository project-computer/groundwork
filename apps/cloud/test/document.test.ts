import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import { CORE_COLLECTIONS, validateDocument } from '../src/sync/document.ts'

const fixture = JSON.parse(
  readFileSync(fileURLToPath(new URL('../../../fixtures/clinic-document.json', import.meta.url)), 'utf8'),
) as Record<string, unknown>

describe('validateDocument', () => {
  it('accepts the shared clinic fixture', () => {
    assert.equal(validateDocument(fixture, (fixture.clinic as { id: string }).id), null)
  })

  it('keeps the core list pinned to the fixture', () => {
    for (const key of CORE_COLLECTIONS) assert.ok(key in fixture, `fixture is missing ${key}`)
  })

  it('rejects a document without a clinic', () => {
    const { clinic: _clinic, ...rest } = fixture
    assert.equal(validateDocument(rest, 'clinic-01'), 'document.clinic is required')
  })

  it('rejects a clinic id that does not match the request', () => {
    assert.equal(validateDocument(fixture, 'another-clinic'), 'document.clinic.id does not match clinicId')
  })

  it('rejects a collection that is not an array', () => {
    assert.equal(validateDocument({ ...fixture, owners: {} }, 'clinic-01'), 'document.owners is required')
    assert.equal(validateDocument({ ...fixture, products: {} }, 'clinic-01'), 'document.products must be an array')
  })

  it('accepts a newer document with extra collections', () => {
    assert.equal(
      validateDocument({ ...fixture, products: [], stockMovements: [] }, 'clinic-01'),
      null,
    )
  })
})
