import { useRouter } from 'expo-router'
import { EnrollForm } from '../src/features/settings/enroll-form'
import { Screen } from '../src/components/screen'
import { translate } from '../src/lib/i18n'

const EnrollPharmacyScreen = () => {
  const router = useRouter()
  const dismiss = (): void => {
    if (router.canGoBack()) router.back()
    else router.replace('/(tabs)/pharmacy')
  }
  return (
    <Screen title={translate('Enroll pharmacy sync')}>
      <EnrollForm target="pharmacy" onEnrolled={dismiss} />
    </Screen>
  )
}

export default EnrollPharmacyScreen
