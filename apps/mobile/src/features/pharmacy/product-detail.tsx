import { ScrollView, StyleSheet, Text, View } from 'react-native'
import {
  batchRemaining,
  formatDate,
  formatExpiry,
  formatMoney,
  formatQuantity,
  isExpired,
  productAvailable,
  productEarliestExpiry,
  productOnHand,
  type PharmacyState,
} from '@groundwork/clinic-core'
import { EmptyState } from '../../components/empty-state'
import { useTheme } from '../../components/theme'
import { translate } from '../../lib/i18n'
import { regulatoryLabelFor, stockMovementLabelFor } from './search'

const SectionTitle = ({ children }: { children: string }) => {
  const theme = useTheme()
  return <Text style={[styles.section, { color: theme.foreground }]}>{children}</Text>
}

export const ProductDetail = ({ document, productId, today }: { document: PharmacyState; productId: string; today: string }) => {
  const theme = useTheme()
  const product = document.products.find((p) => p.id === productId)
  if (!product) {
    return <EmptyState icon="medkit-outline" title={translate('Product not found.')} message={translate('No matches')} />
  }
  const batches = document.batches.filter((b) => b.productId === product.id)
  const movements = document.stockMovements
    .filter((m) => m.productId === product.id)
    .toSorted((a, b) => b.occurredAt.localeCompare(a.occurredAt))
    .slice(0, 50)
  const available = productAvailable(document, product.id, today)
  const onHand = productOnHand(document.stockMovements, product.id)
  const earliest = productEarliestExpiry(document.batches, product.id)

  return (
    <ScrollView contentContainerStyle={styles.root}>
      <Text style={[styles.title, { color: theme.foreground }]}>{product.name}</Text>
      <Text style={{ color: theme.mutedForeground }}>
        {product.sku} · {regulatoryLabelFor(product.regulatory)} · {product.unit} · {formatMoney(product.sellingPriceMinor)}
      </Text>
      <Text style={{ color: theme.foreground }}>
        {translate('Stock')}: {available} {translate('Available')} · {onHand} {translate('On hand')}
        {earliest ? ` · ${translate('Expiry')} ${formatExpiry(earliest)}` : ''}
      </Text>

      <SectionTitle>{translate('Batches')}</SectionTitle>
      {batches.length === 0 ? (
        <Text style={{ color: theme.mutedForeground }}>{translate('No matches')}</Text>
      ) : (
        batches.map((batch) => (
          <View key={batch.id} style={[styles.row, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <Text style={{ color: theme.foreground }}>
              {batch.batchNumber} · {formatExpiry(batch.expiryDate)} · {batchRemaining(document.stockMovements, batch.id)} {product.unit}
            </Text>
            {isExpired(batch.expiryDate, today) ? (
              <Text style={[styles.expired, { color: theme.destructive }]}>{translate('Expired')}</Text>
            ) : null}
          </View>
        ))
      )}

      <SectionTitle>{translate('Movements')}</SectionTitle>
      {movements.length === 0 ? (
        <Text style={{ color: theme.mutedForeground }}>{translate('No matches')}</Text>
      ) : (
        movements.map((movement) => (
          <View key={movement.id} style={[styles.row, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <Text style={{ color: theme.foreground }}>
              {stockMovementLabelFor(movement.type)} · {movement.quantityDelta > 0 ? '+' : ''}
              {formatQuantity(movement.quantityDelta)} {product.unit}
            </Text>
            <Text style={{ color: theme.mutedForeground }}>{formatDate(movement.occurredAt)}</Text>
          </View>
        ))
      )}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  root: { padding: 16, gap: 10 },
  title: { fontSize: 20, fontWeight: '700' },
  section: { fontSize: 16, fontWeight: '700', marginTop: 8 },
  row: { borderWidth: 1, borderRadius: 12, padding: 12, gap: 2 },
  expired: { fontSize: 13, fontWeight: '700' },
})
