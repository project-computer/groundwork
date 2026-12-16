import { useLocalSearchParams, useRouter } from 'expo-router'
import { Screen } from '../../../../../src/components/screen'
import { VisitView } from '../../../../../src/features/patients/visit-view'
import { useMobileStore } from '../../../../../src/store/mobile-store'

const VisitScreen = () => {
  const { id, visitId } = useLocalSearchParams<{ id: string; visitId: string }>()
  const router = useRouter()
  const { store, dispatch, newId } = useMobileStore()
  const visit = store.data.visits.find((row) => row.id === visitId && row.patientId === id)
  const patient = store.data.patients.find((row) => row.id === id)
  const discardVisit = visit
    ? () => {
        dispatch({ type: 'visitDiscard', visitId: visit.id })
        router.back()
      }
    : undefined
  return (
    <Screen>
      <VisitView
        visit={visit}
        patient={patient}
        onBack={() => router.back()}
        newId={newId}
        onPatch={visit ? (patch) => dispatch({ type: 'visitPatch', visitId: visit.id, patch }) : undefined}
        onDiscard={discardVisit}
        attachmentCount={visit ? store.data.attachments.filter((attachment) => attachment.visitId === visit.id).length : undefined}
      />
    </Screen>
  )
}

export default VisitScreen
