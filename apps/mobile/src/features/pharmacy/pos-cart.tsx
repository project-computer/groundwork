import { useMemo, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { formatMoney, type PharmacyAction, type PharmacyState, type Sale } from '@groundwork/clinic-core'
import { Field } from '../../components/field'
import { ListRow } from '../../components/list-row'
import { SegmentedControl } from '../../components/segmented-control'
import { Sheet } from '../../components/sheet'
import { useTheme } from '../../components/theme'
import { translate } from '../../lib/i18n'
import { searchProducts } from './product-search'

interface CartLine {
  key: string
  productId: string
  description: string
  quantity: string
  unitPrice: string
}

export interface PosCartProps {
  data: PharmacyState
  onDispatch: (action: PharmacyAction) => void
}

const toMinor = (value: string): number => Math.round(Number(value || '0') * 100)

let nextLineKey = 0

/** Counter cart (desktop pos-panel parity): a held bill is an open Sale that
 * reserves no stock; stock is allocated only when the sale is settled. */
export const PosCart = ({ data, onDispatch }: PosCartProps) => {
  const theme = useTheme()
  const [mode, setMode] = useState<'new' | 'open'>('new')
  const [lines, setLines] = useState<CartLine[]>([])
  const [query, setQuery] = useState('')
  const [discount, setDiscount] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [detail, setDetail] = useState<Sale | null>(null)

  const openBills = data.sales.filter((sale) => sale.status === 'open')
  const results = useMemo(() => searchProducts(data.products, query).slice(0, 8), [data.products, query])
  const subtotalMinor = lines.reduce((sum, line) => sum + Math.round((Number(line.quantity) || 0) * toMinor(line.unitPrice)), 0)
  const discountMinor = toMinor(discount)
  const totalMinor = subtotalMinor - discountMinor

  const setLine = (key: string, patch: Partial<CartLine>): void => setLines(lines.map((line) => (line.key === key ? { ...line, ...patch } : line)))

  const addProduct = (productId: string): void => {
    const product = data.products.find((row) => row.id === productId)
    if (!product) return
    const existing = lines.find((line) => line.productId === productId)
    if (existing) {
      setLine(existing.key, { quantity: String((Number(existing.quantity) || 0) + 1) })
    } else {
      setLines([...lines, { key: `line-${++nextLineKey}`, productId, description: product.name, quantity: '1', unitPrice: (product.sellingPriceMinor / 100).toFixed(2) }])
    }
    setQuery('')
  }

  const hold = (): void => {
    if (lines.length === 0) return setError(translate('Add at least one item to the bill.'))
    for (const line of lines) {
      if (!Number.isFinite(Number(line.quantity)) || Number(line.quantity) <= 0) return setError(translate('Every line needs a quantity above zero.'))
      if (!Number.isFinite(toMinor(line.unitPrice)) || toMinor(line.unitPrice) < 0) return setError(translate('A price cannot be negative.'))
    }
    if (!Number.isFinite(discountMinor) || discountMinor < 0 || discountMinor > subtotalMinor) return setError(translate('The discount must be between zero and the subtotal.'))
    onDispatch({
      type: 'saleHold',
      kind: 'retail',
      lines: lines.map((line) => ({ productId: line.productId, description: line.description, quantity: Number(line.quantity), unitPriceMinor: toMinor(line.unitPrice) })),
      discountMinor,
    })
    setLines([])
    setDiscount('')
    setError(null)
    setMode('open')
  }

  const loadIntoCart = (sale: Sale): void => {
    setLines(
      sale.lines.map((line) => ({
        key: `line-${++nextLineKey}`,
        productId: line.productId ?? '',
        description: line.description,
        quantity: String(line.quantity),
        unitPrice: (line.unitPriceMinor / 100).toFixed(2),
      })),
    )
    setDiscount(sale.discountMinor ? (sale.discountMinor / 100).toFixed(2) : '')
    setDetail(null)
    setMode('new')
  }

  return (
    <View style={styles.root}>
      <SegmentedControl<'new' | 'open'>
        testID="pos-mode"
        options={[
          { label: translate('New sale'), value: 'new' },
          { label: openBills.length > 0 ? `${translate('Open bills')} (${openBills.length})` : translate('Open bills'), value: 'open' },
        ]}
        value={mode}
        onChange={setMode}
      />

      {mode === 'new' ? (
        <View style={styles.root}>
          <Field testID="pos-search" value={query} onChangeText={setQuery} placeholder={translate('Add by name, SKU or barcode')} />
          {query.trim() !== '' ? (
            results.length === 0 ? (
              <Text style={[styles.body, { color: theme.mutedForeground }]}>{translate('No product matches the current search')}</Text>
            ) : (
              results.map((product) => (
                <ListRow
                  key={product.id}
                  testID={`pos-result-${product.id}`}
                  title={product.name}
                  subtitle={`${product.sku} • ${formatMoney(product.sellingPriceMinor, data.pharmacy.currency)}`}
                  onPress={() => addProduct(product.id)}
                />
              ))
            )
          ) : null}

          {lines.length === 0 ? (
            <Text style={[styles.body, { color: theme.mutedForeground }]}>{translate('The cart is empty. Search above to add an item.')}</Text>
          ) : (
            lines.map((line) => (
              <View key={line.key} style={[styles.line, { borderColor: theme.border }]} testID={`pos-line-${line.productId}`}>
                <View style={styles.lineHead}>
                  <Text style={[styles.lineName, { color: theme.foreground }]}>{line.description}</Text>
                  <Pressable testID={`pos-remove-${line.productId}`} accessibilityRole="button" accessibilityLabel={translate('Remove')} onPress={() => setLines(lines.filter((row) => row.key !== line.key))} style={styles.removeButton}>
                    <Text style={[styles.removeLabel, { color: theme.destructive }]}>×</Text>
                  </Pressable>
                </View>
                <View style={styles.lineFields}>
                  <View style={styles.lineField}>
                    <Field label={translate('Quantity')} value={line.quantity} onChangeText={(quantity) => setLine(line.key, { quantity })} keyboardType="numeric" testID={`pos-quantity-${line.productId}`} />
                  </View>
                  <View style={styles.lineField}>
                    <Field label={translate('Unit price')} value={line.unitPrice} onChangeText={(unitPrice) => setLine(line.key, { unitPrice })} keyboardType="decimal-pad" testID={`pos-price-${line.productId}`} />
                  </View>
                </View>
                <Text style={[styles.body, { color: theme.mutedForeground }]}>{formatMoney(Math.round((Number(line.quantity) || 0) * toMinor(line.unitPrice)), data.pharmacy.currency)}</Text>
              </View>
            ))
          )}

          <Field label={translate('Discount')} value={discount} onChangeText={setDiscount} keyboardType="decimal-pad" placeholder="0.00" accessibilityLabel={translate('Discount')} testID="pos-discount" />

          <View style={styles.totals}>
            <Text style={[styles.body, { color: theme.foreground }]}>{`${translate('Subtotal')}: ${formatMoney(subtotalMinor, data.pharmacy.currency)}`}</Text>
            <Text style={[styles.total, { color: theme.foreground }]} testID="pos-total">{`${translate('Total')}: ${formatMoney(totalMinor, data.pharmacy.currency)}`}</Text>
          </View>

          {error ? (
            <Text style={[styles.error, { color: theme.destructive }]} accessibilityRole="alert" testID="pos-error">
              {error}
            </Text>
          ) : null}
          <Pressable testID="pos-hold" accessibilityRole="button" onPress={hold} style={[styles.hold, { backgroundColor: theme.primary }]}>
            <Text style={[styles.holdLabel, { color: theme.primaryForeground }]}>{translate('Hold bill')}</Text>
          </Pressable>
        </View>
      ) : openBills.length === 0 ? (
        <View style={styles.empty}>
          <Text style={[styles.section, { color: theme.foreground }]}>{translate('No open bills')}</Text>
          <Text style={[styles.body, { color: theme.mutedForeground }]}>{translate('A bill held at the counter waits here until it is settled or voided.')}</Text>
        </View>
      ) : (
        openBills.map((sale) => (
          <ListRow
            key={sale.id}
            testID={`pos-bill-${sale.id}`}
            title={`${sale.number} • ${formatMoney(sale.totalMinor, data.pharmacy.currency)}`}
            subtitle={`${new Date(sale.createdAt).toLocaleDateString()} • ${sale.kind === 'retail' ? translate('Retail') : translate('Clinical')} • ${sale.customerName ?? '—'}`}
            onPress={() => setDetail(sale)}
          />
        ))
      )}

      <Sheet visible={detail !== null} onClose={() => setDetail(null)} title={detail?.number ?? ''}>
        {detail ? (
          <View style={styles.root}>
            {detail.lines.map((line) => (
              <Text key={line.id} style={[styles.body, { color: theme.foreground }]}>
                {`${line.quantity} × ${line.description} — ${formatMoney(Math.round(line.quantity * line.unitPriceMinor), data.pharmacy.currency)}`}
              </Text>
            ))}
            <Text style={[styles.total, { color: theme.foreground }]}>{`${translate('Total')}: ${formatMoney(detail.totalMinor, data.pharmacy.currency)}`}</Text>
            <Pressable testID="pos-load-bill" accessibilityRole="button" onPress={() => loadIntoCart(detail)} style={[styles.hold, { backgroundColor: theme.primary }]}>
              <Text style={[styles.holdLabel, { color: theme.primaryForeground }]}>{translate('Load into cart')}</Text>
            </Pressable>
          </View>
        ) : null}
      </Sheet>
    </View>
  )
}

const styles = StyleSheet.create({
  root: { gap: 10 },
  body: { fontSize: 14 },
  section: { fontSize: 16, fontWeight: '600' },
  empty: { gap: 4 },
  line: { borderWidth: 1, borderRadius: 12, padding: 10, gap: 6 },
  lineHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  lineName: { fontSize: 15, fontWeight: '600', flex: 1 },
  removeButton: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  removeLabel: { fontSize: 20, fontWeight: '700' },
  lineFields: { flexDirection: 'row', gap: 8 },
  lineField: { flex: 1 },
  totals: { gap: 2 },
  total: { fontSize: 18, fontWeight: '700' },
  error: { fontSize: 14, fontWeight: '600' },
  hold: { minHeight: 52, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  holdLabel: { fontSize: 16, fontWeight: '700' },
})
