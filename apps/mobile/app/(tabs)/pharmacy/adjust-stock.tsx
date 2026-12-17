import { useLocalSearchParams, useRouter } from 'expo-router'
import { syncAuthorityRefusal } from '@groundwork/clinic-core'
import { Screen } from '../../../src/components/screen'
import { StockAdjust } from '../../../src/features/pharmacy/stock-adjust'
import { translate } from '../../../src/lib/i18n'
import { usePharmacyStore } from '../../../src/store/pharmacy-store'

const AdjustStockScreen = () => {
  const { batchId } = useLocalSearchParams<{ batchId?: string }>()
  const router = useRouter()
  const { store, dispatch } = usePharmacyStore()
  const refusal = syncAuthorityRefusal(store.session)
  const syncGate = refusal ? { message: refusal.message, lastSyncedAt: store.session.syncedAt } : null
  return (
    <Screen title={translate('Adjust stock')}>
      <StockAdjust data={store.data} batchId={batchId} onDispatch={dispatch} onSaved={() => router.back()} syncGate={syncGate} />
    </Screen>
  )
}

export default AdjustStockScreen
