import { useLocalSearchParams } from 'expo-router'
import { todayKey } from '@groundwork/clinic-core'
import { Screen } from '../../../src/components/screen'
import { ProductDetail } from '../../../src/features/pharmacy/product-detail'
import { translate } from '../../../src/lib/i18n'
import { usePharmacyCatalog } from '../../../src/store/pharmacy-store'

const ProductDetailScreen = () => {
  const { id } = useLocalSearchParams<{ id: string }>()
  const { document, hydrated } = usePharmacyCatalog()
  if (!hydrated) return null
  if (!document) {
    return (
      <Screen title={translate('Pharmacy')}>
        <ProductDetail document={{ products: [], batches: [], stockMovements: [] } as never} productId={id ?? ''} today={todayKey()} />
      </Screen>
    )
  }
  return (
    <Screen title={translate('Product')}>
      <ProductDetail document={document} productId={id ?? ''} today={todayKey()} />
    </Screen>
  )
}

export default ProductDetailScreen
