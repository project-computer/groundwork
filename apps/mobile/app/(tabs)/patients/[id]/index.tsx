import { useLocalSearchParams, useRouter } from 'expo-router'
import { Screen } from '../../../../src/components/screen'
import { PatientProfile } from '../../../../src/features/patients/patient-profile'
import { useMobileStore } from '../../../../src/store/mobile-store'

const PatientProfileScreen = () => {
  const { id } = useLocalSearchParams<{ id: string }>()
  const router = useRouter()
  const { store, photoSource } = useMobileStore()
  return (
    <Screen>
      <PatientProfile
        data={store.data}
        patientId={id ?? ''}
        onOpenVisit={(visitId) => router.push(`/(tabs)/patients/${id}/visits/${visitId}`)}
        onEdit={() => router.push(`/(tabs)/patients/${id}/edit`)}
        withPhotoGallery={Boolean(photoSource)}
      />
    </Screen>
  )
}

export default PatientProfileScreen
