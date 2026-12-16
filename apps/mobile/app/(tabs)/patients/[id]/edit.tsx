import { useLocalSearchParams, useRouter } from 'expo-router'
import { Screen } from '../../../../src/components/screen'
import { EditPatient } from '../../../../src/features/patients/edit-patient'
import { translate } from '../../../../src/lib/i18n'

// Replace (not push) on save so back skips the submitted form.
const EditPatientScreen = () => {
  const { id } = useLocalSearchParams<{ id: string }>()
  const router = useRouter()
  return (
    <Screen title={translate('Edit patient')}>
      <EditPatient patientId={id ?? ''} onSaved={() => router.replace(`/(tabs)/patients/${id ?? ''}`)} onCancel={() => router.back()} />
    </Screen>
  )
}

export default EditPatientScreen
