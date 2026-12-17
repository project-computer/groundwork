import { useRouter } from 'expo-router'
import { EnrollForm } from '../src/features/settings/enroll-form'
import { Screen } from '../src/components/screen'
import { translate } from '../src/lib/i18n'

const EnrollScreen = () => {
  const router = useRouter()
  const dismiss = (): void => {
    if (router.canGoBack()) router.back()
    else router.replace('/(tabs)/settings')
  }
  return (
    <Screen title={translate('Enroll this device')}>
      <EnrollForm onEnrolled={dismiss} />
    </Screen>
  )
}

export default EnrollScreen
