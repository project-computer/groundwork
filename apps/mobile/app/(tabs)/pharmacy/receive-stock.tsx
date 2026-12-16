import { useRouter } from 'expo-router'
import { Screen } from '../../../src/components/screen'
import { ReceiveStock } from '../../../src/features/pharmacy/receive-stock'
import { translate } from '../../../src/lib/i18n'
import { usePharmacyStore } from '../../../src/store/pharmacy-store'

const ReceiveStockScreen = () => {
  const router = useRouter()
  const { store, dispatch } = usePharmacyStore()
  return (
    <Screen title={translate('Receive stock')}>
      <ReceiveStock data={store.data} onDispatch={dispatch} onSaved={() => router.back()} />
    </Screen>
  )
}

export default ReceiveStockScreen
