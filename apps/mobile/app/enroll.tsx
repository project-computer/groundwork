import { useRouter } from 'expo-router'
import { EnrollForm } from '../src/features/settings/enroll-form'
import { Screen } from '../src/components/screen'
import { translate } from '../src/lib/i18n'

/** Device enrollment modal (ADR-0046): Settings → Sync opens this route
 * (presented modally in the root layout) so a clinic can join a sync
 * server after onboarding — enrollment is optional, never a gate. On
 * success the first pull has already run and the modal dismisses back
 * to wherever it was opened from. */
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
