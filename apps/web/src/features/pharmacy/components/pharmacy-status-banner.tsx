import { Trans, useLingui } from '@lingui/react/macro'
import { CloseIcon } from '@solar-icons/react/linear/close'
import { DangerTriangleIcon } from '@solar-icons/react/linear/danger-triangle'
import { ShieldWarningIcon } from '@solar-icons/react/linear/shield-warning'
import { usePharmacy } from '@/app/store/pharmacy-store'

/**
 * The pharmacy counterpart of the clinic's rejection/save banners
 * (BUG-04): the pharmacy reducer records refusals in its own session, and
 * until now nothing rendered them, so a failed charge, refund or receive
 * looked exactly like a successful one. Mirrors the clinic banners'
 * styling and copy; rendered at the top of every pharmacy view.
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
        <div
          className="flex items-start gap-2.5 px-3.5 py-2.5 border border-warning/50 rounded-xl bg-warning/10 text-foreground"
          role="alert"
        >
          <span className="inline-flex mt-0.5 text-warning">
            <ShieldWarningIcon size={16} aria-hidden />
          </span>
          <span className="text-[13px]">{rejection.message}</span>
          <button
            type="button"
            className="icon-button ml-auto"
            onClick={() => dispatch({ type: 'session', patch: { lastRejection: undefined } })}
            aria-label={t`Close`}
          >
            <CloseIcon size={15} aria-hidden />
          </button>
        </div>
      )}
      {saveFailed && (
        <div
          className="flex items-start gap-2.5 px-3.5 py-2.5 border border-destructive/50 rounded-xl bg-destructive/10 text-foreground"
          role="alert"
        >
          <span className="inline-flex mt-0.5 text-destructive">
            <DangerTriangleIcon size={16} aria-hidden />
          </span>
          <div>
            <strong className="block text-[13px] font-bold">
              <Trans>Changes are not being saved to this computer</Trans>
            </strong>
            <span className="text-xs text-muted-foreground">
              {saveFailed} — <Trans>check free disk space before continuing. Your latest changes are still in this window.</Trans>
            </span>
          </div>
          <button
            type="button"
            className="icon-button ml-auto"
            onClick={() => dispatch({ type: 'session', patch: { saveError: undefined } })}
            aria-label={t`Dismiss saving warning`}
          >
            <CloseIcon size={15} aria-hidden />
          </button>
        </div>
      )}
    </div>
  )
}
