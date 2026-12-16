import { useRouter } from 'expo-router'
import { EnrollForm } from '../src/features/settings/enroll-form'
import { Screen } from '../src/components/screen'
import { translate } from '../src/lib/i18n'

/** Pharmacy enrollment modal (#89): the same administrator-token trade as
 * the clinic enrollment, registering this device as its own pharmacy
 * tenant beside the clinic one. Dismisses back on success. */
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
