import { useMemo, type ReactNode } from 'react'
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native'
import {
  isExpired,
  productAvailable,
  productOnHand,
  stockLedger,
  type Batch,
  type PharmacyState,
  type StockMovement,
} from '@groundwork/clinic-core'
import { formatDate, formatExpiry, formatQuantity, todayKey } from '@groundwork/clinic-core/lib/format'
import { EmptyState } from '../../components/empty-state'
import { ListRow } from '../../components/list-row'
import { useTheme } from '../../components/theme'
import { translate } from '../../lib/i18n'
import { REGULATORY_LABEL, STOCK_MOVEMENT_LABEL } from './labels'

export interface ProductDetailProps {
  data: PharmacyState
  productId: string
  /** Opens the edit form (route pushes it); omitted renders read-only. */
  onEdit?: () => void
  /** Opens the stock-adjust form for a batch; omitted leaves batch rows read-only. */
  onAdjustBatch?: (batchId: string) => void
}

const quantityText = (value: number, unit: string): string => `${formatQuantity(value)} ${unit}`
const deltaText = (value: number): string => (value > 0 ? `+${formatQuantity(value)}` : formatQuantity(value))
const qtyRemaining = (remaining: number, unit: string): string => `${formatQuantity(remaining)} ${unit}`

export const ProductDetail = ({ data, productId, onEdit, onAdjustBatch }: ProductDetailProps) => {
  const theme = useTheme()
  const today = todayKey()
  const product = data.products.find((row) => row.id === productId)
  const ledger = useMemo(() => stockLedger(data.stockMovements), [data.stockMovements])

  if (!product) {
    return (
      <View style={styles.root}>
        <EmptyState icon="medkit-outline" title={translate('Product not found')} message={translate('This product is not on this device yet. Sync and try again.')} />
      </View>
    )
  }

  const batches: { batch: Batch; remaining: number }[] = data.batches
    .filter((batch) => batch.productId === product.id)
    .map((batch) => ({ batch, remaining: ledger.byBatch.get(batch.id) ?? 0 }))
    .toSorted(
      (a, b) =>
        (a.batch.expiryDate ?? '9999-12').localeCompare(b.batch.expiryDate ?? '9999-12') ||
        a.batch.batchNumber.localeCompare(b.batch.batchNumber),
    )
  const batchNumberById = new Map(data.batches.map((batch) => [batch.id, batch.batchNumber]))
  const movements: StockMovement[] = data.stockMovements
    .filter((movement) => movement.productId === product.id)
    .toSorted((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt))

  const detail = (label: string, value: string): ReactNode => (
    <Text key={label} style={[styles.detail, { color: theme.foreground }]}>
      <Text style={{ color: theme.mutedForeground }}>{label}: </Text>
      {value}
    </Text>
  )
  const sectionTitle = (title: string): ReactNode => (
    <Text style={[styles.section, { color: theme.foreground }]} accessibilityRole="header">
      {title}
    </Text>
  )

  return (
    <FlatList
      testID="product-movement-list"
      data={movements}
      keyExtractor={(movement) => movement.id}
      contentContainerStyle={styles.list}
      initialNumToRender={12}
      maxToRenderPerBatch={12}
      windowSize={5}
      ListHeaderComponent={
        <View style={styles.root}>
          <Text style={[styles.name, { color: theme.foreground }]} accessibilityRole="header">
            {product.name}
          </Text>
          <Text style={[styles.detail, { color: theme.mutedForeground }]}>
            {product.sku} • {REGULATORY_LABEL[product.regulatory]()}
          </Text>
          {detail(translate('Available'), quantityText(productAvailable(data, product.id, today), product.unit))}
          {detail(translate('On hand'), quantityText(productOnHand(data.stockMovements, product.id), product.unit))}
          {detail(translate('Minimum stock'), formatQuantity(product.minimumStock))}
          {product.barcode ? detail(translate('Barcode'), product.barcode) : null}
          {onEdit ? (
            <Pressable testID="product-edit" accessibilityRole="button" onPress={onEdit} style={[styles.editButton, { borderColor: theme.border }]}>
              <Text style={[styles.editLabel, { color: theme.primary }]}>{translate('Edit product')}</Text>
            </Pressable>
          ) : null}

          {sectionTitle(translate('Batches'))}
          {batches.length === 0 ? (
            <EmptyState icon="medkit-outline" title={translate('No stock received for this product.')} />
          ) : (
            batches.map(({ batch, remaining }) => (
              <ListRow
                key={batch.id}
                testID={`product-batch-${batch.id}`}
                title={batch.batchNumber}
                subtitle={`${translate('Expiry')}: ${formatExpiry(batch.expiryDate)} • ${qtyRemaining(remaining, product.unit)}`}
                onPress={onAdjustBatch ? () => onAdjustBatch(batch.id) : undefined}
                trailing={
                  isExpired(batch.expiryDate, today) ? (
                    <View testID={`product-batch-expired-${batch.id}`} style={[styles.badge, { backgroundColor: theme.muted, borderColor: theme.border }]}>
                      <Text style={[styles.badgeLabel, { color: theme.destructive }]}>{translate('Expired')}</Text>
                    </View>
                  ) : undefined
                }
              />
            ))
          )}

          {sectionTitle(translate('Stock movements'))}
        </View>
      }
      ListEmptyComponent={<EmptyState icon="medkit-outline" title={translate('No stock movements yet.')} />}
      renderItem={({ item: movement }) => (
        <ListRow
          testID={`product-movement-${movement.id}`}
          title={`${STOCK_MOVEMENT_LABEL[movement.type]()} • ${deltaText(movement.quantityDelta)}`}
          subtitle={[
            formatDate(movement.occurredAt),
            batchNumberById.get(movement.batchId),
            movement.reason,
          ]
            .filter(Boolean)
            .join(' • ')}
        />
      )}
    />
  )
}

const styles = StyleSheet.create({
  root: { gap: 8 },
  list: { gap: 8, paddingBottom: 16 },
  name: { fontSize: 22, fontWeight: '700' },
  detail: { fontSize: 15 },
  section: { fontSize: 17, fontWeight: '600', marginTop: 12 },
  badge: { borderRadius: 999, borderWidth: 1, paddingHorizontal: 8, paddingVertical: 3 },
  badgeLabel: { fontSize: 12, fontWeight: '600' },
  editButton: { minHeight: 44, borderWidth: 1, borderRadius: 10, alignItems: 'center', justifyContent: 'center', marginTop: 6 },
  editLabel: { fontSize: 15, fontWeight: '600' },
})
