import { Screen } from '../../../src/components/screen'
import { SupplierList } from '../../../src/features/pharmacy/supplier-list'
import { translate } from '../../../src/lib/i18n'
import { usePharmacyStore } from '../../../src/store/pharmacy-store'

const SuppliersScreen = () => {
  const { store, dispatch } = usePharmacyStore()
  return (
    <Screen title={translate('Suppliers')}>
      <SupplierList suppliers={store.data.suppliers} onDispatch={dispatch} />
    </Screen>
  )
}

export default SuppliersScreen
