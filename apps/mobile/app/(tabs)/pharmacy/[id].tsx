import { useLocalSearchParams } from 'expo-router'
import { Screen } from '../../../src/components/screen'
import { ProductDetail } from '../../../src/features/pharmacy/product-detail'
import { usePharmacyStore } from '../../../src/store/pharmacy-store'

const ProductDetailScreen = () => {
  const { id } = useLocalSearchParams<{ id: string }>()
  const { store } = usePharmacyStore()
  return (
    <Screen scroll={false}>
      <ProductDetail data={store.data} productId={id ?? ''} />
    </Screen>
  )
}

export default ProductDetailScreen
