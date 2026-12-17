import { useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import type { PharmacyAction, PharmacyState } from '@groundwork/clinic-core'
import { Field } from '../../components/field'
import { useTheme } from '../../components/theme'
import { translate } from '../../lib/i18n'
import { SyncGateNotice, type SyncGate } from './sync-gate-notice'

interface Line {
  key: string
  productId: string
  quantity: string
  batchNumber: string
  expiryDate: string
  unitCost: string
}

let nextLineKey = 0
const blankLine = (): Line => ({ key: `line-${++nextLineKey}`, productId: '', quantity: '', batchNumber: '', expiryDate: '', unitCost: '' })

export interface ReceiveStockProps {
  data: PharmacyState
  onDispatch: (action: PharmacyAction) => void
  onSaved: () => void
  /** Settle-only-when-synced: why finalizing is refused right now (null/omitted = allowed). */
  syncGate?: SyncGate | null
}

const toMinor = (value: string): number => Math.round(Number(value || '0') * 100)
const EXPIRY_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/

/** Receive a supplier invoice into stock (desktop receive-stock-dialog parity):
 * each line creates its Batch and Stock Movement together in the reducer. */
export const ReceiveStock = ({ data, onDispatch, onSaved, syncGate }: ReceiveStockProps) => {
  const theme = useTheme()
  const [supplierId, setSupplierId] = useState('')
  const [invoiceNumber, setInvoiceNumber] = useState('')
  const [lines, setLines] = useState<Line[]>([blankLine()])
  const [error, setError] = useState<string | null>(null)

  const setLine = (index: number, patch: Partial<Line>): void => {
    setLines(lines.map((line, i) => (i === index ? { ...line, ...patch } : line)))
  }

  const submit = (): void => {
    if (syncGate) return setError(syncGate.message)
    if (!supplierId) return setError(translate('Choose a supplier before receiving stock.'))
    const invoice = invoiceNumber.trim()
    if (!invoice) return setError(translate('Enter the supplier invoice number.'))
    if (data.purchases.some((purchase) => purchase.supplierId === supplierId && purchase.invoiceNumber.toLowerCase() === invoice.toLowerCase())) {
      return setError(translate('This supplier invoice was already received. Use a new invoice or check the purchase history.'))
    }
    for (const line of lines) {
      const product = data.products.find((row) => row.id === line.productId)
      if (!product) return setError(translate('One of the selected products no longer exists.'))
      const quantity = Number(line.quantity)
      if (!Number.isFinite(quantity) || quantity <= 0) return setError(`${translate('Enter a quantity above zero for')} ${product.name}.`)
      if (!Number.isFinite(toMinor(line.unitCost)) || toMinor(line.unitCost) < 0) return setError(`${translate('Enter a valid unit cost for')} ${product.name}.`)
      if (product.trackBatches && !line.batchNumber.trim()) return setError(`${translate('Enter the batch number for')} ${product.name}.`)
      if (product.trackExpiry && !line.expiryDate) return setError(`${translate('Enter the expiry month for')} ${product.name}.`)
      if (line.expiryDate && !EXPIRY_PATTERN.test(line.expiryDate)) return setError(`${translate('Use a YYYY-MM expiry for')} ${product.name}.`)
    }
    onDispatch({
      type: 'purchaseReceive',
      supplierId,
      invoiceNumber: invoice,
      lines: lines.map((line) => ({
        productId: line.productId,
        batchNumber: line.batchNumber.trim(),
        expiryDate: line.expiryDate || undefined,
        quantity: Number(line.quantity),
        unitCostMinor: toMinor(line.unitCost),
      })),
    })
    onSaved()
  }

  return (
    <View style={styles.root}>
      <Text style={[styles.section, { color: theme.foreground }]} accessibilityRole="header">
        {translate('Supplier')}
      </Text>
      {data.suppliers.length === 0 ? (
        <Text style={[styles.body, { color: theme.mutedForeground }]}>{translate('No suppliers yet.')}</Text>
      ) : (
        <View style={styles.chips}>
          {data.suppliers.map((supplier) => {
            const active = supplier.id === supplierId
            return (
              <Pressable
                key={supplier.id}
                testID={`receive-supplier-${supplier.id}`}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                onPress={() => setSupplierId(supplier.id)}
                style={[styles.chip, { borderColor: active ? theme.primary : theme.border }]}
              >
                <Text style={[styles.chipLabel, { color: active ? theme.primary : theme.foreground }]}>{supplier.name}</Text>
              </Pressable>
            )
          })}
        </View>
      )}
      <Field label={translate('Invoice number')} value={invoiceNumber} onChangeText={setInvoiceNumber} accessibilityLabel={translate('Invoice number')} testID="receive-invoice" />

      {lines.map((line, index) => {
        const product = data.products.find((row) => row.id === line.productId)
        return (
          <View key={line.key} style={[styles.line, { borderColor: theme.border }]} testID={`receive-line-${index}`}>
            <View style={styles.lineHead}>
              <Text style={[styles.section, { color: theme.foreground }]} accessibilityRole="header">
                {`${translate('Line')} ${index + 1}`}
              </Text>
              {lines.length > 1 ? (
                <Pressable testID={`receive-remove-line-${index}`} accessibilityRole="button" accessibilityLabel={translate('Remove')} onPress={() => setLines(lines.filter((_, i) => i !== index))} style={styles.removeButton}>
                  <Text style={[styles.removeLabel, { color: theme.destructive }]}>×</Text>
                </Pressable>
              ) : null}
            </View>
            <View style={styles.chips}>
              {data.products.map((row) => {
                const active = row.id === line.productId
                return (
                  <Pressable
                    key={row.id}
                    testID={`receive-product-${index}-${row.id}`}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    onPress={() => setLine(index, { productId: row.id })}
                    style={[styles.chip, { borderColor: active ? theme.primary : theme.border }]}
                  >
                    <Text style={[styles.chipLabel, { color: active ? theme.primary : theme.foreground }]}>{row.name}</Text>
                  </Pressable>
                )
              })}
            </View>
            <Field label={translate('Quantity')} value={line.quantity} onChangeText={(quantity) => setLine(index, { quantity })} keyboardType="numeric" accessibilityLabel={translate('Quantity')} testID={`receive-quantity-${index}`} />
            <Field label={translate('Unit cost')} value={line.unitCost} onChangeText={(unitCost) => setLine(index, { unitCost })} keyboardType="decimal-pad" accessibilityLabel={translate('Unit cost')} testID={`receive-unit-cost-${index}`} />
            <Field
              label={product?.trackBatches === false ? translate('Lot number (optional)') : translate('Lot number')}
              value={line.batchNumber}
              onChangeText={(batchNumber) => setLine(index, { batchNumber })}
              accessibilityLabel={translate('Lot number')}
              testID={`receive-lot-${index}`}
            />
            <Field
              label={product?.trackExpiry === false ? translate('Expiry month (optional, YYYY-MM)') : translate('Expiry month (YYYY-MM)')}
              value={line.expiryDate}
              onChangeText={(expiryDate) => setLine(index, { expiryDate })}
              placeholder="YYYY-MM"
              accessibilityLabel={translate('Expiry month')}
              testID={`receive-expiry-${index}`}
            />
          </View>
        )
      })}

      <Pressable testID="receive-add-line" accessibilityRole="button" onPress={() => setLines([...lines, blankLine()])} style={[styles.addButton, { borderColor: theme.border }]}>
        <Text style={[styles.addLabel, { color: theme.primary }]}>{translate('Add line')}</Text>
      </Pressable>

      {error ? (
        <Text style={[styles.error, { color: theme.destructive }]} accessibilityRole="alert" testID="receive-form-error">
          {error}
        </Text>
      ) : null}
      <SyncGateNotice gate={syncGate} />
      <Pressable testID="receive-submit" accessibilityRole="button" onPress={submit} style={[styles.submit, { backgroundColor: theme.primary }]}>
        <Text style={[styles.submitLabel, { color: theme.primaryForeground }]}>{translate('Receive stock')}</Text>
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
  line: { borderWidth: 1, borderRadius: 12, padding: 10, gap: 8 },
  lineHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  removeButton: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  removeLabel: { fontSize: 20, fontWeight: '700' },
  addButton: { minHeight: 44, borderWidth: 1, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  addLabel: { fontSize: 15, fontWeight: '600' },
  error: { fontSize: 14, fontWeight: '600' },
  submit: { minHeight: 52, borderRadius: 12, alignItems: 'center', justifyContent: 'center', marginTop: 6 },
  submitLabel: { fontSize: 16, fontWeight: '700' },
})
