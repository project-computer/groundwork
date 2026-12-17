import { useLocalSearchParams, useRouter } from 'expo-router'
import { Screen } from '../../../src/components/screen'
import { ProductDetail } from '../../../src/features/pharmacy/product-detail'
import { usePharmacyStore } from '../../../src/store/pharmacy-store'

const ProductDetailScreen = () => {
  const { id } = useLocalSearchParams<{ id: string }>()
  const router = useRouter()
  const { store } = usePharmacyStore()
  return (
    <Screen scroll={false}>
      <ProductDetail
        data={store.data}
        productId={id ?? ''}
        onEdit={() => router.push(`/(tabs)/pharmacy/edit/${id ?? ''}`)}
        onAdjustBatch={(batchId) => router.push(`/(tabs)/pharmacy/adjust-stock?batchId=${batchId}`)}
      />
    </Screen>
  )
}

export default ProductDetailScreen
