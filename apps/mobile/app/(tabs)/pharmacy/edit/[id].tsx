import { useLocalSearchParams, useRouter } from 'expo-router'
import { Screen } from '../../../../src/components/screen'
import { ProductForm } from '../../../../src/features/pharmacy/product-form'
import { translate } from '../../../../src/lib/i18n'
import { usePharmacyStore } from '../../../../src/store/pharmacy-store'

const EditProductScreen = () => {
  const { id } = useLocalSearchParams<{ id: string }>()
  const router = useRouter()
  const { store, dispatch } = usePharmacyStore()
  const product = store.data.products.find((row) => row.id === id)
  return (
    <Screen title={translate('Edit product')}>
      <ProductForm products={store.data.products} product={product} onDispatch={dispatch} onSaved={() => router.back()} />
    </Screen>
  )
}

export default EditProductScreen
