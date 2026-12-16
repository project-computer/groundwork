import { useRouter } from 'expo-router'
import { Screen } from '../../../src/components/screen'
import { PatientList } from '../../../src/features/patients/patient-list'
import { translate } from '../../../src/lib/i18n'
import { useMobileStore } from '../../../src/store/mobile-store'

const PatientsScreen = () => {
  const router = useRouter()
  const { store, syncNow } = useMobileStore()
  return (
    <Screen title={translate('Patients')} scroll={false}>
      <PatientList
        data={store.data}
        onOpenPatient={(id) => router.push(`/(tabs)/patients/${id}`)}
        onRegisterPatient={() => router.push('/(tabs)/patients/new')}
        refreshing={store.session.syncStatus === 'syncing'}
        onRefresh={() => void syncNow()}
      />
    </Screen>
  )
}

export default PatientsScreen
