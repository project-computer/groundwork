import { useLocalSearchParams, useRouter } from 'expo-router'
import { Screen } from '../../../../../src/components/screen'
import { VisitView } from '../../../../../src/features/patients/visit-view'
import { useMobileStore } from '../../../../../src/store/mobile-store'

const VisitScreen = () => {
  const { id, visitId } = useLocalSearchParams<{ id: string; visitId: string }>()
  const router = useRouter()
  const { store } = useMobileStore()
  const visit = store.data.visits.find((row) => row.id === visitId && row.patientId === id)
  return (
    <Screen>
      <VisitView visit={visit} onBack={() => router.back()} />
    </Screen>
  )
}

export default VisitScreen
