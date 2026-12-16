import { useMemo, useState } from 'react'
import { FlatList, StyleSheet, Text, View } from 'react-native'
import { productAvailable, stockLevel, type PharmacyState } from '@groundwork/clinic-core'
import { EmptyState } from '../../components/empty-state'
import { Field } from '../../components/field'
import { ListRow } from '../../components/list-row'
import { useTheme } from '../../components/theme'
import { translate } from '../../lib/i18n'
import { filterProducts, regulatoryLabelFor } from './search'

const StockBadge = ({ level }: { level: 'out' | 'low' }) => {
  const theme = useTheme()
  const background = level === 'out' ? theme.destructive : theme.muted
  const color = level === 'out' ? '#ffffff' : theme.foreground
  return (
    <View style={[styles.badge, { backgroundColor: background }]}>
      <Text style={[styles.badgeText, { color }]}>{translate(level === 'out' ? 'Out of stock' : 'Low stock')}</Text>
    </View>
  )
}

export const ProductList = ({
  document,
  today,
  onOpenProduct,
}: {
  document: PharmacyState
  today: string
  onOpenProduct: (productId: string) => void
}) => {
  const theme = useTheme()
  const [query, setQuery] = useState('')
  const results = useMemo(() => filterProducts(document.products, query), [document.products, query])

  if (document.products.length === 0) {
    return (
      <EmptyState
        icon="medkit-outline"
        title={translate('No products found.')}
        message={translate('Products you stock will appear here.')}
      />
    )
  }

  return (
    <View style={styles.root}>
      <Field testID="product-search" value={query} onChangeText={setQuery} placeholder={translate('Search products')} />
      {results.length === 0 ? (
        <Text style={{ color: theme.mutedForeground }}>{translate('No matches')}</Text>
      ) : (
        <FlatList
          contentContainerStyle={styles.list}
          data={results}
          keyExtractor={(p) => p.id}
          renderItem={({ item }) => {
            const available = productAvailable(document, item.id, today)
            const level = stockLevel(available, item.minimumStock)
            return (
              <ListRow
                testID={`product-row-${item.id}`}
                title={item.name}
                subtitle={`${item.sku} · ${regulatoryLabelFor(item.regulatory)} · ${translate('Stock')} ${available} ${item.unit}`}
                trailing={level !== 'ok' ? <StockBadge level={level} /> : undefined}
                onPress={() => onOpenProduct(item.id)}
              />
            )
          }}
        />
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, gap: 12 },
  list: { gap: 8, paddingBottom: 16 },
  badge: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 },
  badgeText: { fontSize: 12, fontWeight: '700' },
})
