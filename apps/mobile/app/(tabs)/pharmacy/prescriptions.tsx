import { Screen } from '../../../src/components/screen'
import { Prescriptions } from '../../../src/features/pharmacy/prescriptions'
import { translate } from '../../../src/lib/i18n'
import { usePharmacyStore } from '../../../src/store/pharmacy-store'

const PrescriptionsScreen = () => {
  const { store, dispatch } = usePharmacyStore()
  return (
    <Screen title={translate('Prescriptions')}>
      <Prescriptions data={store.data} onDispatch={dispatch} lastRejection={store.session.lastRejection} />
    </Screen>
  )
}

export default PrescriptionsScreen
