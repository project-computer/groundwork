import { describe, expect, it } from 'vitest'
import type { PharmacyIdentity } from '@/shared/domain/pharmacy-document'
import { licenseProfileStatus } from '../license-profile'

type License = NonNullable<PharmacyIdentity['license']>

const TODAY = '2026-12-31'

const license = (overrides: Partial<License> = {}): License => ({
  licenseNumber: 'ภ.ย.3/2569-001',
  licenseType: 'ภ.ย.3',
  responsiblePractitioner: 'ภก. สมชาย ใจดี',
  premisesAddress: '120 Silom Rd, Bangkok',
  validFrom: '2026-01-01',
  validUntil: '2028-12-31',
  ...overrides,
})

describe('licenseProfileStatus', () => {
  it('is missing when no license or license number was recorded', () => {
    expect(licenseProfileStatus(undefined, TODAY)).toBe('missing')
    expect(licenseProfileStatus(license({ licenseNumber: '' }), TODAY)).toBe('missing')
    expect(licenseProfileStatus(license({ licenseNumber: '   ' }), TODAY)).toBe('missing')
  })

  it('is incomplete when the responsible practitioner is missing', () => {
    expect(licenseProfileStatus(license({ responsiblePractitioner: '' }), TODAY)).toBe('incomplete')
    expect(licenseProfileStatus(license({ responsiblePractitioner: '   ' }), TODAY)).toBe('incomplete')
  })

  it('is incomplete when the recorded license has expired', () => {
    expect(licenseProfileStatus(license({ validUntil: '2026-11-30' }), TODAY)).toBe('incomplete')
    expect(licenseProfileStatus(license({ validUntil: '2026-12-01' }), TODAY)).toBe('recorded')
  })

  it('is recorded when a complete license number and practitioner are present', () => {
    expect(licenseProfileStatus(license(), TODAY)).toBe('recorded')
    expect(licenseProfileStatus(license({ validUntil: undefined }), TODAY)).toBe('recorded')
  })
})
