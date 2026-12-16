import type { Product } from '@groundwork/clinic-core'
import { translate } from '../../lib/i18n'

/** Catalog search (#90): narrows by name, SKU, or barcode — the same fields
 * the web products panel searches. Empty query returns everything. */
export const filterProducts = (products: readonly Product[], query: string): Product[] => {
  const needle = query.trim().toLowerCase()
  if (!needle) return [...products]
  return products.filter(
    (p) =>
      p.name.toLowerCase().includes(needle) ||
      p.sku.toLowerCase().includes(needle) ||
      (p.barcode?.toLowerCase().includes(needle) ?? false),
  )
}

/** Regulatory classification shown as the web label text (catalog-backed). */
const REGULATORY_LABELS: Record<Product['regulatory'], string> = {
  veterinary_medicine: 'Veterinary medicine',
  veterinary_food: 'Veterinary food',
  general_retail: 'General retail',
  medical_supply: 'Medical supply',
  controlled: 'Controlled',
  unclassified: 'Unclassified',
}

export const regulatoryLabelFor = (value: Product['regulatory']): string => translate(REGULATORY_LABELS[value])

/** Stock movement type shown as the web label text (catalog-backed). */
const MOVEMENT_LABELS: Record<string, string> = {
  purchase_received: 'Purchase received',
  retail_sale: 'Retail sale',
  clinical_dispensing: 'Clinical dispensing',
  customer_return: 'Customer return',
  supplier_return: 'Supplier return',
  expired: 'Expired',
  damaged: 'Damaged',
  stock_count: 'Stock count',
  internal_consumption: 'Internal use',
}

export const stockMovementLabelFor = (type: string): string => translate(MOVEMENT_LABELS[type] ?? type)
