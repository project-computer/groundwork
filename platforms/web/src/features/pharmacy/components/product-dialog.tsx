import { useState } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { usePharmacy } from '@/app/store/pharmacy-store'
import {
  PRODUCT_CATEGORIES,
  PRODUCT_TYPES,
  REGULATORY_CLASSIFICATIONS,
  type Product,
  type ProductCategory,
  type ProductType,
  type RegulatoryClassification,
} from '@/shared/domain/pharmacy-document'
import { productCategoryLabel, productTypeLabel, regulatoryLabel } from '@/shared/lib/format'
import { Button } from '@/shared/ui/button'
import { Input } from '@/shared/ui/input'
import { Field } from '@/shared/ui/patterns/fields'
import { Modal } from '@/shared/ui/patterns/modal'
import { Select } from '@/shared/ui/select'
import { Switch } from '@/shared/ui/switch'

interface ProductDialogProps {
  /** Omitted when creating a new product. */
  product?: Product
  onClose: () => void
}

interface Draft {
  name: string
  sku: string
  barcode: string
  category: ProductCategory
  type: ProductType
  brand: string
  unit: string
  activeIngredient: string
  strength: string
  dosageForm: string
  species: string
  registrationNumber: string
  purchasePrice: string
  sellingPrice: string
  minimumStock: string
  storageRequirements: string
  regulatory: RegulatoryClassification
  trackBatches: boolean
  trackExpiry: boolean
  requiresPrescription: boolean
}

const emptyDraft = (): Draft => ({
  name: '',
  sku: '',
  barcode: '',
  category: 'medicine',
  type: 'medicine',
  brand: '',
  unit: 'box',
  activeIngredient: '',
  strength: '',
  dosageForm: '',
  species: '',
  registrationNumber: '',
  purchasePrice: '0.00',
  sellingPrice: '0.00',
  minimumStock: '0',
  storageRequirements: '',
  regulatory: 'unclassified',
  trackBatches: true,
  trackExpiry: true,
  requiresPrescription: false,
})

const draftOf = (product: Product): Draft => ({
  name: product.name,
  sku: product.sku,
  barcode: product.barcode ?? '',
  category: product.category,
  type: product.type,
  brand: product.brand ?? '',
  unit: product.unit,
  activeIngredient: product.activeIngredient ?? '',
  strength: product.strength ?? '',
  dosageForm: product.dosageForm ?? '',
  species: product.species ?? '',
  registrationNumber: product.registrationNumber ?? '',
  purchasePrice: (product.purchasePriceMinor / 100).toFixed(2),
  sellingPrice: (product.sellingPriceMinor / 100).toFixed(2),
  minimumStock: String(product.minimumStock),
  storageRequirements: product.storageRequirements ?? '',
  regulatory: product.regulatory,
  trackBatches: product.trackBatches,
  trackExpiry: product.trackExpiry,
  requiresPrescription: product.requiresPrescription ?? false,
})

const optional = (value: string): string | undefined => value.trim() || undefined

/** Major-unit text → integer minor units (ADR 0005). */
const toMinor = (value: string): number => Math.round(Number(value || '0') * 100)

/**
 * Catalog create/edit. The form is grouped into progressive sections instead
 * of one long field list; the store still owns every invariant (unique SKU,
 * non-negative amounts) so the dialog never becomes the authority.
 */
export const ProductDialog = ({ product, onClose }: ProductDialogProps) => {
  const { dispatch } = usePharmacy()
  const { t } = useLingui()
  const [draft, setDraft] = useState<Draft>(() => (product ? draftOf(product) : emptyDraft()))
  const [error, setError] = useState<string | null>(null)
  const [errorField, setErrorField] = useState<string | null>(null)

  const set = (patch: Partial<Draft>) => setDraft({ ...draft, ...patch })

  const fail = (message: string, field: string) => {
    setError(message)
    setErrorField(field)
    document.getElementById(field)?.focus()
  }

  const submit = () => {
    if (!draft.name.trim()) return fail(t`Give the product a name.`, 'product-name')
    if (!draft.sku.trim()) return fail(t`Give the product an SKU.`, 'product-sku')
    if (!draft.unit.trim()) return fail(t`Choose the stock unit.`, 'product-unit')
    const purchase = toMinor(draft.purchasePrice)
    const selling = toMinor(draft.sellingPrice)
    const minimum = Number(draft.minimumStock || '0')
    if (!Number.isFinite(purchase) || purchase < 0) return fail(t`Enter a valid purchase price.`, 'product-purchase-price')
    if (!Number.isFinite(selling) || selling < 0) return fail(t`Enter a valid selling price.`, 'product-selling-price')
    if (!Number.isFinite(minimum) || minimum < 0) return fail(t`Minimum stock cannot be negative.`, 'product-minimum-stock')

    const payload = {
      name: draft.name.trim(),
      sku: draft.sku.trim(),
      barcode: optional(draft.barcode),
      category: draft.category,
      type: draft.type,
      brand: optional(draft.brand),
      unit: draft.unit.trim(),
      activeIngredient: optional(draft.activeIngredient),
      strength: optional(draft.strength),
      dosageForm: optional(draft.dosageForm),
      species: optional(draft.species),
      registrationNumber: optional(draft.registrationNumber),
      purchasePriceMinor: purchase,
      sellingPriceMinor: selling,
      minimumStock: minimum,
      storageRequirements: optional(draft.storageRequirements),
      regulatory: draft.regulatory,
      trackBatches: draft.trackBatches,
      trackExpiry: draft.trackExpiry,
      requiresPrescription: draft.requiresPrescription,
    }
    if (product) {
      dispatch({ type: 'productUpdate', id: product.id, patch: payload })
    } else {
      dispatch({ type: 'productCreate', product: payload })
    }
    onClose()
  }

  return (
    <Modal
      title={product ? <Trans>Edit product</Trans> : <Trans>Add product</Trans>}
      subtitle={<Trans>Catalog, pricing, stock tracking and regulatory classification.</Trans>}
      onClose={onClose}
      wide
    >
      <form
        onSubmit={(event) => {
          event.preventDefault()
          submit()
        }}
      >
        <h3 className="form-section-title">
          <Trans>General</Trans>
        </h3>
        <div className="form-grid">
          <Field label={t`Product name`} htmlFor="product-name">
            <Input id="product-name" name="product-name" autoComplete="off" value={draft.name} aria-invalid={errorField === 'product-name' || undefined} onChange={(event) => set({ name: event.target.value })} />
          </Field>
          <Field label={t`SKU`} htmlFor="product-sku">
            <Input id="product-sku" name="product-sku" autoComplete="off" spellCheck={false} value={draft.sku} aria-invalid={errorField === 'product-sku' || undefined} onChange={(event) => set({ sku: event.target.value })} />
          </Field>
          <Field label={t`Barcode`} htmlFor="product-barcode">
            <Input id="product-barcode" name="product-barcode" autoComplete="off" spellCheck={false} value={draft.barcode} onChange={(event) => set({ barcode: event.target.value })} />
          </Field>
          <Field label={t`Brand`} htmlFor="product-brand">
            <Input id="product-brand" name="product-brand" autoComplete="off" value={draft.brand} onChange={(event) => set({ brand: event.target.value })} />
          </Field>
          <Field label={t`Category`} htmlFor="product-category">
            <Select id="product-category" name="product-category" value={draft.category} onValueChange={(category) => set({ category })} options={PRODUCT_CATEGORIES.map((value) => ({ value, label: productCategoryLabel[value] }))} />
          </Field>
          <Field label={t`Product type`} htmlFor="product-type">
            <Select id="product-type" name="product-type" value={draft.type} onValueChange={(type) => set({ type })} options={PRODUCT_TYPES.map((value) => ({ value, label: productTypeLabel[value] }))} />
          </Field>
          <Field label={t`Stock unit`} htmlFor="product-unit">
            <Input id="product-unit" name="product-unit" autoComplete="off" placeholder={t`box, bottle, tablet`} value={draft.unit} aria-invalid={errorField === 'product-unit' || undefined} onChange={(event) => set({ unit: event.target.value })} />
          </Field>
          <Field label={t`Storage requirements`} htmlFor="product-storage">
            <Input id="product-storage" name="product-storage" autoComplete="off" placeholder={t`e.g. cool, dry place`} value={draft.storageRequirements} onChange={(event) => set({ storageRequirements: event.target.value })} />
          </Field>
        </div>

        <h3 className="form-section-title">
          <Trans>Medicine information</Trans>
        </h3>
        <div className="form-grid">
          <Field label={t`Active ingredient`} htmlFor="product-ingredient">
            <Input id="product-ingredient" name="product-ingredient" autoComplete="off" value={draft.activeIngredient} onChange={(event) => set({ activeIngredient: event.target.value })} />
          </Field>
          <Field label={t`Strength`} htmlFor="product-strength">
            <Input id="product-strength" name="product-strength" autoComplete="off" placeholder={t`e.g. 50 mg`} value={draft.strength} onChange={(event) => set({ strength: event.target.value })} />
          </Field>
          <Field label={t`Dosage form`} htmlFor="product-dosage">
            <Input id="product-dosage" name="product-dosage" autoComplete="off" placeholder={t`e.g. tablet, syrup`} value={draft.dosageForm} onChange={(event) => set({ dosageForm: event.target.value })} />
          </Field>
          <Field label={t`Species`} htmlFor="product-species">
            <Input id="product-species" name="product-species" autoComplete="off" placeholder={t`e.g. dog, cat`} value={draft.species} onChange={(event) => set({ species: event.target.value })} />
          </Field>
          <Field label={t`Registration number`} htmlFor="product-registration">
            <Input id="product-registration" name="product-registration" autoComplete="off" spellCheck={false} value={draft.registrationNumber} onChange={(event) => set({ registrationNumber: event.target.value })} />
          </Field>
        </div>

        <h3 className="form-section-title">
          <Trans>Pricing</Trans>
        </h3>
        <div className="form-grid">
          <Field label={t`Purchase price`} htmlFor="product-purchase-price">
            <Input id="product-purchase-price" name="product-purchase-price" type="number" min="0" step="0.01" inputMode="decimal" value={draft.purchasePrice} aria-invalid={errorField === 'product-purchase-price' || undefined} onChange={(event) => set({ purchasePrice: event.target.value })} />
          </Field>
          <Field label={t`Selling price`} htmlFor="product-selling-price">
            <Input id="product-selling-price" name="product-selling-price" type="number" min="0" step="0.01" inputMode="decimal" value={draft.sellingPrice} aria-invalid={errorField === 'product-selling-price' || undefined} onChange={(event) => set({ sellingPrice: event.target.value })} />
          </Field>
        </div>

        <h3 className="form-section-title">
          <Trans>Inventory</Trans>
        </h3>
        <div className="form-grid">
          <Field label={t`Minimum stock`} htmlFor="product-minimum-stock">
            <Input id="product-minimum-stock" name="product-minimum-stock" type="number" min="0" step="1" inputMode="numeric" value={draft.minimumStock} aria-invalid={errorField === 'product-minimum-stock' || undefined} onChange={(event) => set({ minimumStock: event.target.value })} />
          </Field>
          <div className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2">
            <div>
              <strong className="text-sm">
                <Trans>Track batches</Trans>
              </strong>
              <p className="text-xs text-muted-foreground">
                <Trans>Keep a lot number for every receipt.</Trans>
              </p>
            </div>
            <Switch checked={draft.trackBatches} onCheckedChange={(checked) => set({ trackBatches: checked })} aria-label={t`Track batches`} />
          </div>
          <div className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2">
            <div>
              <strong className="text-sm">
                <Trans>Track expiry</Trans>
              </strong>
              <p className="text-xs text-muted-foreground">
                <Trans>Expired stock stops being available.</Trans>
              </p>
            </div>
            <Switch checked={draft.trackExpiry} onCheckedChange={(checked) => set({ trackExpiry: checked })} aria-label={t`Track expiry`} />
          </div>
          <div className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2">
            <div>
              <strong className="text-sm">
                <Trans>Prescription only</Trans>
              </strong>
              <p className="text-xs text-muted-foreground">
                <Trans>Dispensed from a visit, not sold at the counter.</Trans>
              </p>
            </div>
            <Switch checked={draft.requiresPrescription} onCheckedChange={(checked) => set({ requiresPrescription: checked })} aria-label={t`Prescription only`} />
          </div>
        </div>

        <h3 className="form-section-title">
          <Trans>Regulatory information</Trans>
        </h3>
        <div className="form-grid">
          <Field label={t`Classification`} htmlFor="product-regulatory">
            <Select id="product-regulatory" name="product-regulatory" value={draft.regulatory} onValueChange={(regulatory) => set({ regulatory })} options={REGULATORY_CLASSIFICATIONS.map((value) => ({ value, label: regulatoryLabel[value] }))} />
          </Field>
        </div>
        <p className="form-hint">
          <Trans>Classification is recorded per product. It is not proof of ข.ย.3 eligibility or pharmacy compliance.</Trans>
        </p>

        {error && (
          <p className="form-hint is-bad" role="alert">
            {error}
          </p>
        )}
        <div className="panel-footer">
          <Button variant="outline" type="button" onClick={onClose}>
            <Trans>Cancel</Trans>
          </Button>
          <Button type="submit">
            {product ? <Trans>Save changes</Trans> : <Trans>Add product</Trans>}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
