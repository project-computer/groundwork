import { useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { batchRemaining, type PharmacyAction, type PharmacyState, type StockAdjustmentKind } from '@groundwork/clinic-core'
import { formatExpiry, formatQuantity } from '@groundwork/clinic-core/lib/format'
import { Field } from '../../components/field'
import { useTheme } from '../../components/theme'
import { translate } from '../../lib/i18n'
import { SyncGateNotice, type SyncGate } from './sync-gate-notice'

const KINDS: { value: StockAdjustmentKind; label: () => string }[] = [
  { value: 'stock_count', label: () => translate('Stock count correction') },
  { value: 'damaged', label: () => translate('Damaged') },
  { value: 'expired', label: () => translate('Expired write-off') },
  { value: 'supplier_return', label: () => translate('Return to supplier') },
  { value: 'internal_consumption', label: () => translate('Internal use') },
]

export interface StockAdjustProps {
  data: PharmacyState
  /** Preselected when opened from a batch row. */
  batchId?: string
  onDispatch: (action: PharmacyAction) => void
  onSaved: () => void
  /** Settle-only-when-synced: why finalizing is refused right now (null/omitted = allowed). */
  syncGate?: SyncGate | null
}

/** Manual stock movement (desktop adjust-stock-dialog parity): a count enters
 * the counted quantity, every other reason removes it; the reducer owns the
 * balance check and the required reason. */
export const StockAdjust = ({ data, batchId, onDispatch, onSaved, syncGate }: StockAdjustProps) => {
  const theme = useTheme()
  const productById = new Map(data.products.map((product) => [product.id, product]))
  const [selectedId, setSelectedId] = useState(batchId ?? data.batches[0]?.id ?? '')
  const [kind, setKind] = useState<StockAdjustmentKind>('stock_count')
  const [quantity, setQuantity] = useState('')
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)

  const selected = data.batches.find((row) => row.id === selectedId)
  const product = selected ? productById.get(selected.productId) : undefined
  const remaining = selected ? batchRemaining(data.stockMovements, selected.id) : 0
  const parsed = Number(quantity)
  const delta = kind === 'stock_count' ? (Number.isFinite(parsed) ? parsed - remaining : 0) : Number.isFinite(parsed) ? -Math.abs(parsed) : 0

  const submit = (): void => {
    if (syncGate) return setError(syncGate.message)
    if (!selected || !product) return setError(translate('Choose a batch to adjust.'))
    if (!quantity.trim() || !Number.isFinite(parsed)) return setError(translate('Enter a quantity.'))
    if (kind === 'stock_count' && parsed < 0) return setError(translate('The counted quantity cannot be negative.'))
    if (kind !== 'stock_count' && parsed <= 0) return setError(translate('Enter a quantity above zero to remove.'))
    if (!reason.trim()) return setError(translate('Give a reason for the adjustment.'))
    onDispatch({ type: 'stockAdjust', batchId: selected.id, kind, quantityDelta: delta, reason })
    onSaved()
  }

  return (
    <View style={styles.root}>
      <Text style={[styles.section, { color: theme.foreground }]} accessibilityRole="header">
        {translate('Batch')}
      </Text>
      {data.batches.length === 0 ? (
        <Text style={[styles.body, { color: theme.mutedForeground }]}>{translate('No stock received yet')}</Text>
      ) : (
        <View style={styles.chips}>
          {data.batches.map((batch) => {
            const rowProduct = productById.get(batch.productId)
            const active = batch.id === selectedId
            return (
              <Pressable
                key={batch.id}
                testID={`adjust-batch-${batch.id}`}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                onPress={() => setSelectedId(batch.id)}
                style={[styles.chip, { borderColor: active ? theme.primary : theme.border }]}
              >
                <Text style={[styles.chipLabel, { color: active ? theme.primary : theme.foreground }]}>
                  {`${rowProduct?.name ?? batch.productId} · ${batch.batchNumber} · ${formatExpiry(batch.expiryDate)} · ${formatQuantity(batchRemaining(data.stockMovements, batch.id))} ${rowProduct?.unit ?? ''}`}
                </Text>
              </Pressable>
            )
          })}
        </View>
      )}

      <Text style={[styles.section, { color: theme.foreground }]} accessibilityRole="header">
        {translate('Reason type')}
      </Text>
      <View style={styles.chips}>
        {KINDS.map((option) => {
          const active = option.value === kind
          return (
            <Pressable
              key={option.value}
              testID={`adjust-kind-${option.value}`}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              onPress={() => {
                setKind(option.value)
                setQuantity('')
              }}
              style={[styles.chip, { borderColor: active ? theme.primary : theme.border }]}
            >
              <Text style={[styles.chipLabel, { color: active ? theme.primary : theme.foreground }]}>{option.label()}</Text>
            </Pressable>
          )
        })}
      </View>

      <Field
        label={kind === 'stock_count' ? translate('Counted quantity') : translate('Quantity to remove')}
        value={quantity}
        onChangeText={setQuantity}
        keyboardType="decimal-pad"
        accessibilityLabel={kind === 'stock_count' ? translate('Counted quantity') : translate('Quantity to remove')}
        testID="adjust-quantity"
      />
      <Field label={translate('Reason')} value={reason} onChangeText={setReason} placeholder={translate('e.g. broken bottle during count')} accessibilityLabel={translate('Reason')} testID="adjust-reason" />

      {error ? (
        <Text style={[styles.error, { color: theme.destructive }]} accessibilityRole="alert" testID="adjust-form-error">
          {error}
        </Text>
      ) : null}
      <SyncGateNotice gate={syncGate} />
      <Pressable testID="adjust-submit" accessibilityRole="button" onPress={submit} style={[styles.submit, { backgroundColor: theme.primary }]}>
        <Text style={[styles.submitLabel, { color: theme.primaryForeground }]}>{translate('Adjust stock')}</Text>
      </Pressable>
    </View>
  )
}

const styles = StyleSheet.create({
  root: { gap: 10 },
  section: { fontSize: 16, fontWeight: '600', marginTop: 6 },
  body: { fontSize: 14 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, minHeight: 44, justifyContent: 'center' },
  chipLabel: { fontSize: 14, fontWeight: '600' },
  error: { fontSize: 14, fontWeight: '600' },
  submit: { minHeight: 52, borderRadius: 12, alignItems: 'center', justifyContent: 'center', marginTop: 6 },
  submitLabel: { fontSize: 16, fontWeight: '700' },
})
