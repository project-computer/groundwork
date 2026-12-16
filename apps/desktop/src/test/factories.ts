import { createEmptyPharmacyState, type PharmacyState } from '@/shared/domain/pharmacy-document'
import { createEmptyClinicState, type ClinicState } from '@/shared/domain/types'
import { initialPharmacySession, type PharmacyStore } from '@/app/store/pharmacy-store'
import { initialSession, type Store } from '@/app/store/store'

/** Shared store factories for reducer tests (one per document kind). */

export const clinicBaseStore = (data?: Partial<ClinicState>): Store => ({
  data: { ...createEmptyClinicState(), ...data },
  session: { ...initialSession },
})

export const pharmacyBaseStore = (data?: Partial<PharmacyState>): PharmacyStore => ({
  data: { ...createEmptyPharmacyState(), ...data },
  session: { ...initialPharmacySession },
})

export const pharmacyProductDraft = {
  name: 'Amoxicillin 50 mg',
  sku: 'AMOX-50',
  category: 'medicine' as const,
  type: 'medicine' as const,
  regulatory: 'veterinary_medicine' as const,
  unit: 'box',
  purchasePriceMinor: 12000,
  sellingPriceMinor: 18000,
  trackBatches: true,
  trackExpiry: true,
  minimumStock: 5,
}
