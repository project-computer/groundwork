import { useRouter } from 'expo-router'
import { Screen } from '../../../src/components/screen'
import { RegisterPatient } from '../../../src/features/patients/register-patient'
import { translate } from '../../../src/lib/i18n'

/** Modal registration (W2): success replaces the form with the new
 * Patient's profile so back never returns to the submitted form. */
const NewPatientScreen = () => {
  const router = useRouter()
  return (
    <Screen title={translate('Register patient')}>
      <RegisterPatient
        onRegistered={(patientId) => router.replace(`/(tabs)/patients/${patientId}`)}
        onCancel={() => router.back()}
      />
    </Screen>
  )
}

export default NewPatientScreen
