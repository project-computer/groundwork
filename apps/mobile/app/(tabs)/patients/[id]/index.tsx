import { useLocalSearchParams, useRouter } from 'expo-router'
import { newVisit } from '@groundwork/clinic-core'
import { Screen } from '../../../../src/components/screen'
import { PatientProfile } from '../../../../src/features/patients/patient-profile'
import { useMobileStore } from '../../../../src/store/mobile-store'

const PatientProfileScreen = () => {
  const { id } = useLocalSearchParams<{ id: string }>()
  const router = useRouter()
  const { store, dispatch, newId, photoSource } = useMobileStore()
  const startVisit = (): void => {
    if (!id) return
    const visit = newVisit(newId(), id, new Date().toISOString())
    dispatch({ type: 'visitStart', visit })
    router.push(`/(tabs)/patients/${id}/visits/${visit.id}`)
  }
  return (
    <Screen>
      <PatientProfile
        data={store.data}
        patientId={id ?? ''}
        onOpenVisit={(visitId) => router.push(`/(tabs)/patients/${id}/visits/${visitId}`)}
        onEdit={() => router.push(`/(tabs)/patients/${id}/edit`)}
        onStartVisit={startVisit}
        withPhotoGallery={Boolean(photoSource)}
      />
    </Screen>
  )
}

export default PatientProfileScreen
