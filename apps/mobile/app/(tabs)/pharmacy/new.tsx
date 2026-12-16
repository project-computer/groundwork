import { useRouter } from 'expo-router'
import { Screen } from '../../../src/components/screen'
import { ProductForm } from '../../../src/features/pharmacy/product-form'
import { translate } from '../../../src/lib/i18n'
import { usePharmacyStore } from '../../../src/store/pharmacy-store'

const NewProductScreen = () => {
  const router = useRouter()
  const { store, dispatch } = usePharmacyStore()
  return (
    <Screen title={translate('Add product')}>
      <ProductForm products={store.data.products} onDispatch={dispatch} onSaved={() => router.back()} />
    </Screen>
  )
}

export default NewProductScreen
