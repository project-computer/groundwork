import { isExpired } from '@/shared/domain/pharmacy'
import type { PharmacyIdentity } from '@/shared/domain/pharmacy-document'

type LicenseProfileStatus = 'missing' | 'incomplete' | 'recorded'

/**
 * Truthful summary of the saved pharmacy license profile: missing until a
 * license number is recorded, incomplete without a responsible practitioner
 * or once `validUntil` has passed, recorded otherwise.
 */
export const licenseProfileStatus = (license: PharmacyIdentity['license'], today: string): LicenseProfileStatus => {
  if (!license?.licenseNumber.trim()) return 'missing'
  if (!license.responsiblePractitioner.trim() || (license.validUntil && isExpired(license.validUntil, today))) return 'incomplete'
  return 'recorded'
}
