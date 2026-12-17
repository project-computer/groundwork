import { useRouter } from 'expo-router'
import { syncAuthorityRefusal } from '@groundwork/clinic-core'
import { Screen } from '../../../src/components/screen'
import { ReceiveStock } from '../../../src/features/pharmacy/receive-stock'
import { translate } from '../../../src/lib/i18n'
import { usePharmacyStore } from '../../../src/store/pharmacy-store'

const ReceiveStockScreen = () => {
  const router = useRouter()
  const { store, dispatch } = usePharmacyStore()
  const refusal = syncAuthorityRefusal(store.session)
  const syncGate = refusal ? { message: refusal.message, lastSyncedAt: store.session.syncedAt } : null
  return (
    <Screen title={translate('Receive stock')}>
      <ReceiveStock data={store.data} onDispatch={dispatch} onSaved={() => router.back()} syncGate={syncGate} />
    </Screen>
  )
}

export default ReceiveStockScreen
