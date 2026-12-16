import type { RegulatoryClassification, StockLevel, StockMovementType } from '@groundwork/clinic-core'
import { translate } from '../../lib/i18n'

export const REGULATORY_LABEL: Record<RegulatoryClassification, () => string> = {
  veterinary_medicine: () => translate('Veterinary medicine'),
  veterinary_food: () => translate('Veterinary food'),
  general_retail: () => translate('General retail'),
  medical_supply: () => translate('Medical supply'),
  controlled: () => translate('Controlled'),
  unclassified: () => translate('Unclassified'),
}

export const STOCK_MOVEMENT_LABEL: Record<StockMovementType, () => string> = {
  purchase_received: () => translate('Purchase received'),
  retail_sale: () => translate('Retail sale'),
  clinical_dispensing: () => translate('Clinical dispensing'),
  customer_return: () => translate('Customer return'),
  supplier_return: () => translate('Supplier return'),
  expired: () => translate('Expired'),
  damaged: () => translate('Damaged'),
  stock_count: () => translate('Stock count'),
  internal_consumption: () => translate('Internal use'),
}

export const stockLevelLabel = (level: StockLevel): string =>
  level === 'out' ? translate('Out of stock') : level === 'low' ? translate('Low stock') : translate('In stock')
