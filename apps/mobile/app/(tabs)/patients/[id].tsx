import { useLocalSearchParams } from 'expo-router'
import { Screen } from '../../../src/components/screen'
import { PatientProfile } from '../../../src/features/patients/patient-profile'
import { useMobileStore } from '../../../src/store/mobile-store'

export default () => {
  const { id } = useLocalSearchParams<{ id: string }>()
  const { store } = useMobileStore()
  return (
    <Screen>
      <PatientProfile data={store.data} patientId={id ?? ''} />
    </Screen>
  )
}
