import { useMemo, useState, type ReactNode } from 'react'
import { FlatList, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native'
import { productAvailable, stockLevel, type PharmacyState } from '@groundwork/clinic-core'
import { formatQuantity, todayKey } from '@groundwork/clinic-core/lib/format'
import { EmptyState } from '../../components/empty-state'
import { Field } from '../../components/field'
import { ListRow } from '../../components/list-row'
import { useTheme } from '../../components/theme'
import { translate } from '../../lib/i18n'
import { REGULATORY_LABEL, stockLevelLabel } from './labels'
import { searchProducts } from './product-search'

export interface ProductListProps {
  data: PharmacyState
  onOpenProduct: (id: string) => void
  refreshing?: boolean
  onRefresh?: () => void
}

export const ProductList = ({ data, onOpenProduct, refreshing = false, onRefresh }: ProductListProps) => {
  const theme = useTheme()
  const [query, setQuery] = useState('')
  const today = todayKey()
  const results = useMemo(() => searchProducts(data.products, query), [data.products, query])

  const refreshControl = onRefresh ? (
    <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={theme.primary} colors={[theme.primary]} />
  ) : undefined
  const withRefresh = (emptyState: ReactNode): ReactNode => (
    <ScrollView refreshControl={refreshControl} contentContainerStyle={styles.list}>
      {emptyState}
    </ScrollView>
  )

  return (
    <View style={styles.root}>
      <Field testID="product-search" value={query} onChangeText={setQuery} placeholder={translate('Search by name, SKU or barcode')} />
      {data.products.length === 0 ? (
        withRefresh(<EmptyState icon="medkit-outline" title={translate('No products yet')} message={translate('Products synced to this device will appear here.')} />)
      ) : results.length === 0 ? (
        withRefresh(<EmptyState icon="search-outline" title={translate('No product matches the current search')} message={translate('Try a different name, SKU or barcode.')} />)
      ) : (
        <FlatList
          testID="product-list"
          data={results}
          keyExtractor={(product) => product.id}
          contentContainerStyle={styles.list}
          initialNumToRender={12}
          maxToRenderPerBatch={12}
          windowSize={5}
          refreshControl={refreshControl}
          renderItem={({ item: product }) => {
            const available = productAvailable(data, product.id, today)
            const level = stockLevel(available, product.minimumStock)
            return (
              <ListRow
                testID={`product-row-${product.id}`}
                title={product.name}
                subtitle={`${product.sku} • ${REGULATORY_LABEL[product.regulatory]()} • ${formatQuantity(available)} ${product.unit}`}
                trailing={
                  <View
                    testID={`product-stock-${product.id}`}
                    style={[styles.badge, { backgroundColor: theme.muted, borderColor: theme.border }]}
                  >
                    <Text
                      style={[
                        styles.badgeLabel,
                        {
                          color:
                            level === 'out' ? theme.destructive : level === 'low' ? theme.foreground : theme.accentForeground,
                        },
                      ]}
                    >
                      {stockLevelLabel(level)}
                    </Text>
                  </View>
                }
                onPress={() => onOpenProduct(product.id)}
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
  badge: { borderRadius: 999, borderWidth: 1, paddingHorizontal: 8, paddingVertical: 3 },
  badgeLabel: { fontSize: 12, fontWeight: '600' },
})
