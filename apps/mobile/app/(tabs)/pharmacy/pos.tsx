import { Screen } from '../../../src/components/screen'
import { PosCart } from '../../../src/features/pharmacy/pos-cart'
import { translate } from '../../../src/lib/i18n'
import { usePharmacyStore } from '../../../src/store/pharmacy-store'

const PosScreen = () => {
  const { store, dispatch } = usePharmacyStore()
  return (
    <Screen title={translate('Point of sale')}>
      <PosCart data={store.data} onDispatch={dispatch} />
    </Screen>
  )
}

export default PosScreen
