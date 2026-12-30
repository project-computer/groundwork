import { Trans, useLingui } from '@lingui/react/macro'
import { useClinic } from '@/app/store/store'
import { AlertBanner } from '@/shared/ui/patterns/alert-banner'

/**
 * Shown while the app cannot persist the clinic document. Every change the
 * clinic makes is at risk until a save succeeds again, so the warning stays
 * on top of the workspace and is only dismissed once the operator has seen it.
 */
export const SaveErrorBanner = () => {
  const { session, dispatch } = useClinic()
  const { t } = useLingui()
  if (!session.saveError) return null
  return (
    <AlertBanner
      tone="destructive"
      className="mt-3 mx-6"
      title={<Trans>Changes are not being saved to this computer</Trans>}
      onDismiss={() => dispatch({ type: 'session', patch: { saveError: undefined } })}
      dismissLabel={t`Dismiss saving warning`}
    >
      {session.saveError} — <Trans>check free disk space before continuing. Your latest changes are still in this window.</Trans>
    </AlertBanner>
  )
}
