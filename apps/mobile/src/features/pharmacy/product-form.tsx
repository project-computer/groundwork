import { useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { REGULATORY_CLASSIFICATIONS, type PharmacyAction, type Product, type RegulatoryClassification } from '@groundwork/clinic-core'
import { Field } from '../../components/field'
import { useTheme } from '../../components/theme'
import { translate } from '../../lib/i18n'
import { REGULATORY_LABEL } from './labels'

export interface ProductFormProps {
  products: Product[]
  /** Omitted when creating. */
  product?: Product
  onDispatch: (action: PharmacyAction) => void
  onSaved: () => void
}

interface Draft {
  name: string
  sku: string
  barcode: string
  unit: string
  purchasePrice: string
  sellingPrice: string
  minimumStock: string
  regulatory: RegulatoryClassification
}

const emptyDraft = (): Draft => ({
  name: '',
  sku: '',
  barcode: '',
  unit: 'box',
  purchasePrice: '0.00',
  sellingPrice: '0.00',
  minimumStock: '0',
  regulatory: 'unclassified',
})

const draftOf = (product: Product): Draft => ({
  name: product.name,
  sku: product.sku,
  barcode: product.barcode ?? '',
  unit: product.unit,
  purchasePrice: (product.purchasePriceMinor / 100).toFixed(2),
  sellingPrice: (product.sellingPriceMinor / 100).toFixed(2),
  minimumStock: String(product.minimumStock),
  regulatory: product.regulatory,
})

const optional = (value: string): string | undefined => value.trim() || undefined

/** Major-unit text → integer minor units (ADR 0005). */
const toMinor = (value: string): number => Math.round(Number(value || '0') * 100)

/** Catalog create/edit (desktop product-dialog parity); the reducer owns every invariant. */
export const ProductForm = ({ products, product, onDispatch, onSaved }: ProductFormProps) => {
  const theme = useTheme()
  const [draft, setDraft] = useState<Draft>(() => (product ? draftOf(product) : emptyDraft()))
  const [error, setError] = useState<string | null>(null)

  const set = (patch: Partial<Draft>): void => setDraft({ ...draft, ...patch })

  const submit = (): void => {
    if (!draft.name.trim()) return setError(translate('Give the product a name.'))
    if (!draft.sku.trim()) return setError(translate('Give the product an SKU.'))
    if (!draft.unit.trim()) return setError(translate('Choose the stock unit.'))
    const sku = draft.sku.trim()
    if (products.some((row) => row.id !== product?.id && row.sku.toLowerCase() === sku.toLowerCase())) {
      return setError(`SKU ${sku} is already used by another product.`)
    }
    const purchase = toMinor(draft.purchasePrice)
    const selling = toMinor(draft.sellingPrice)
    const minimum = Number(draft.minimumStock || '0')
    if (!Number.isFinite(purchase) || purchase < 0) return setError(translate('Enter a valid purchase price.'))
    if (!Number.isFinite(selling) || selling < 0) return setError(translate('Enter a valid selling price.'))
    if (!Number.isFinite(minimum) || minimum < 0) return setError(translate('Minimum stock cannot be negative.'))

    const payload = {
      name: draft.name.trim(),
      sku,
      barcode: optional(draft.barcode),
      category: product?.category ?? 'medicine',
      type: product?.type ?? 'medicine',
      brand: product?.brand,
      unit: draft.unit.trim(),
      activeIngredient: product?.activeIngredient,
      strength: product?.strength,
      dosageForm: product?.dosageForm,
      species: product?.species,
      registrationNumber: product?.registrationNumber,
      purchasePriceMinor: purchase,
      sellingPriceMinor: selling,
      minimumStock: minimum,
      storageRequirements: product?.storageRequirements,
      regulatory: draft.regulatory,
      trackBatches: product?.trackBatches ?? true,
      trackExpiry: product?.trackExpiry ?? true,
      requiresPrescription: product?.requiresPrescription ?? false,
    } as const
    if (product) onDispatch({ type: 'productUpdate', id: product.id, patch: payload })
    else onDispatch({ type: 'productCreate', product: payload })
    onSaved()
  }

  return (
    <View style={styles.root}>
      <Field label={translate('Product name')} value={draft.name} onChangeText={(name) => set({ name })} accessibilityLabel={translate('Product name')} testID="product-name" />
      <Field label={translate('SKU')} value={draft.sku} onChangeText={(sku) => set({ sku })} accessibilityLabel={translate('SKU')} testID="product-sku" />
      <Field label={translate('Barcode')} value={draft.barcode} onChangeText={(barcode) => set({ barcode })} accessibilityLabel={translate('Barcode')} testID="product-barcode" />
      <Field label={translate('Stock unit')} value={draft.unit} onChangeText={(unit) => set({ unit })} placeholder={translate('box, bottle, tablet')} accessibilityLabel={translate('Stock unit')} testID="product-unit" />
      <Field label={translate('Purchase price')} value={draft.purchasePrice} onChangeText={(purchasePrice) => set({ purchasePrice })} keyboardType="decimal-pad" accessibilityLabel={translate('Purchase price')} testID="product-purchase-price" />
      <Field label={translate('Selling price')} value={draft.sellingPrice} onChangeText={(sellingPrice) => set({ sellingPrice })} keyboardType="decimal-pad" accessibilityLabel={translate('Selling price')} testID="product-selling-price" />
      <Field label={translate('Minimum stock')} value={draft.minimumStock} onChangeText={(minimumStock) => set({ minimumStock })} keyboardType="numeric" accessibilityLabel={translate('Minimum stock')} testID="product-minimum-stock" />

      <Text style={[styles.section, { color: theme.foreground }]} accessibilityRole="header">
        {translate('Classification')}
      </Text>
      <View style={styles.chips}>
        {REGULATORY_CLASSIFICATIONS.map((value) => {
          const selected = draft.regulatory === value
          return (
            <Pressable
              key={value}
              testID={`product-regulatory-${value}`}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              onPress={() => set({ regulatory: value })}
              style={[styles.chip, { borderColor: selected ? theme.primary : theme.border }]}
            >
              <Text style={[styles.chipLabel, { color: selected ? theme.primary : theme.foreground }]}>{REGULATORY_LABEL[value]()}</Text>
            </Pressable>
          )
        })}
      </View>

      {error ? (
        <Text style={[styles.error, { color: theme.destructive }]} accessibilityRole="alert" testID="product-form-error">
          {error}
        </Text>
      ) : null}
      <Pressable testID="product-submit" accessibilityRole="button" onPress={submit} style={[styles.submit, { backgroundColor: theme.primary }]}>
        <Text style={[styles.submitLabel, { color: theme.primaryForeground }]}>{product ? translate('Save changes') : translate('Add product')}</Text>
      </Pressable>
    </View>
  )
}

const styles = StyleSheet.create({
  root: { gap: 10 },
  section: { fontSize: 16, fontWeight: '600', marginTop: 6 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, minHeight: 44, justifyContent: 'center' },
  chipLabel: { fontSize: 14, fontWeight: '600' },
  error: { fontSize: 14, fontWeight: '600' },
  submit: { minHeight: 52, borderRadius: 12, alignItems: 'center', justifyContent: 'center', marginTop: 6 },
  submitLabel: { fontSize: 16, fontWeight: '700' },
})
