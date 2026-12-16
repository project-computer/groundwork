import { useRouter } from 'expo-router'
import { Screen } from '../../../src/components/screen'
import { RegisterPatient } from '../../../src/features/patients/register-patient'
import { translate } from '../../../src/lib/i18n'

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
