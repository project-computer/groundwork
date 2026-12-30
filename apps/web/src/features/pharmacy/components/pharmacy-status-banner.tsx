import { Trans, useLingui } from '@lingui/react/macro'
import { usePharmacy } from '@/app/store/pharmacy-store'
import { AlertBanner } from '@/shared/ui/patterns/alert-banner'

/**
 * The pharmacy counterpart of the clinic's rejection/save banners
 * (BUG-04): the pharmacy reducer records refusals in its own session, and
 * until now nothing rendered them, so a failed charge, refund or receive
 * looked exactly like a successful one. Mirrors the clinic banners' styling
 * and copy; rendered at the top of every pharmacy view.
 */
export const PharmacyStatusBanner = () => {
  const { session, dispatch } = usePharmacy()
  const { t } = useLingui()
  const rejection = session.lastRejection
  const saveFailed = session.saveStatus === 'failed' ? session.saveError : undefined
  if (!rejection && !saveFailed) return null
  return (
    <div className="flex flex-col gap-2.5">
      {rejection && (
        <AlertBanner
          tone="warning"
          onDismiss={() => dispatch({ type: 'session', patch: { lastRejection: undefined } })}
          dismissLabel={t`Close`}
        >
          {rejection.message}
        </AlertBanner>
      )}
      {saveFailed && (
        <AlertBanner
          tone="destructive"
          title={<Trans>Changes are not being saved to this computer</Trans>}
          onDismiss={() => dispatch({ type: 'session', patch: { saveError: undefined } })}
          dismissLabel={t`Dismiss saving warning`}
        >
          {saveFailed} — <Trans>check free disk space before continuing. Your latest changes are still in this window.</Trans>
        </AlertBanner>
      )}
    </div>
  )
}
