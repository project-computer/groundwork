import { i18n, type MessageDescriptor } from '@lingui/core'
import { msg } from '@lingui/core/macro'
import type { Sex, Species } from '@/shared/domain/types'
import type { PaymentMethod, ProductCategory, ProductType, RegulatoryClassification, SaleStatus, StockMovementType } from '@/shared/domain/pharmacy-document'

/**
 * Turns a map of Lingui message descriptors into a map of lazily translated
 * strings. Property access always reads the active locale, so `map[key]`
 * call sites keep working across language switches.
 */
const translatedMap = <K extends string>(messages: Record<K, MessageDescriptor>): Record<K, string> => {
  const output = {} as Record<K, string>
  for (const key of Object.keys(messages) as K[]) {
    Object.defineProperty(output, key, {
      enumerable: true,
      get: () => i18n._(messages[key]),
    })
  }
  return output
}

/**
 * Pure formatters (dates, money, MRNs) moved to @groundwork/clinic-core
 * in the Phase 1 extraction (ADR-0039); re-exported here so every existing
 * `@/shared/lib/format` import keeps working. The Lingui-backed label maps
 * below stay web-side: shared code must not depend on Lingui macros.
 */
export * from '@groundwork/clinic-core/lib/format'

export const speciesLabel = translatedMap<Species>({
  Dog: msg`Dog`,
  Cat: msg`Cat`,
  Rabbit: msg`Rabbit`,
  Bird: msg`Bird`,
  Other: msg`Other`,
})

export const sexLabel = translatedMap<Sex>({
  Male: msg`Male`,
  Female: msg`Female`,
  'Male (neutered)': msg`Male (neutered)`,
  'Female (spayed)': msg`Female (spayed)`,
  Unknown: msg`Unknown`,
})

const statusMessages: Record<string, MessageDescriptor> = {
  provisional: msg`provisional`,
  confirmed: msg`confirmed`,
  photo: msg`photo`,
  document: msg`document`,
  booked: msg`booked`,
  checked_in: msg`checked in`,
  in_consult: msg`in consultation`,
  completed: msg`completed`,
  cancelled: msg`cancelled`,
  no_show: msg`no show`,
}

/** Human-readable status label; unknown statuses fall back to the raw value. */
export const statusLabel = (status: string): string => {
  const descriptor = statusMessages[status]
  return descriptor ? i18n._(descriptor) : status.replace(/_/g, ' ')
}

export const productCategoryLabel = translatedMap<ProductCategory>({
  medicine: msg`Medicine`,
  veterinary_food: msg`Veterinary food`,
  pet_food: msg`Pet food`,
  accessory: msg`Accessory`,
  medical_supply: msg`Medical supply`,
})

export const productTypeLabel = translatedMap<ProductType>({
  medicine: msg`Medicine`,
  food: msg`Food`,
  accessory: msg`Accessory`,
  supply: msg`Supply`,
})

export const regulatoryLabel = translatedMap<RegulatoryClassification>({
  veterinary_medicine: msg`Veterinary medicine`,
  veterinary_food: msg`Veterinary food`,
  general_retail: msg`General retail`,
  medical_supply: msg`Medical supply`,
  controlled: msg`Controlled`,
  unclassified: msg`Unclassified`,
})

export const stockMovementLabel = translatedMap<StockMovementType>({
  purchase_received: msg`Purchase received`,
  retail_sale: msg`Retail sale`,
  clinical_dispensing: msg`Clinical dispensing`,
  customer_return: msg`Customer return`,
  supplier_return: msg`Supplier return`,
  expired: msg`Expired`,
  damaged: msg`Damaged`,
  stock_count: msg`Stock count`,
  internal_consumption: msg`Internal use`,
})

export const paymentMethodLabel = translatedMap<PaymentMethod>({
  cash: msg`Cash`,
  bank_transfer: msg`Bank transfer`,
  qr: msg`QR payment`,
  card: msg`Card`,
  other: msg`Other`,
})

export const saleStatusLabel = translatedMap<SaleStatus>({
  open: msg`Open`,
  paid: msg`Paid`,
  voided: msg`Voided`,
})

