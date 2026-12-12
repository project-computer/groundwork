import { CloseIcon } from '@solar-icons/react/linear/close'
import { ShieldWarningIcon } from '@solar-icons/react/linear/shield-warning'
import { useLingui } from '@lingui/react/macro'
import { useClinic } from '@/app/store/store'

/**
 * Explains the last dispatch the reducer refused (ADR-0015): stock floors,
 * payment rules, RBAC. The reducer clears it on the next successful commit,
 * so the banner disappears as soon as the clinic does something that works.
 */
export const RejectionBanner = () => {
  const { session, dispatch } = useClinic()
  const { t } = useLingui()
  if (!session.lastRejection) return null
  return (
    <div
      className="flex items-start gap-2.5 mt-3 mx-6 px-3.5 py-2.5 border border-warning/50 rounded-xl bg-warning/10 text-foreground"
      role="alert"
    >
      <span className="inline-flex mt-0.5 text-warning">
        <ShieldWarningIcon size={16} aria-hidden />
      </span>
      <span className="text-[13px]">{session.lastRejection.message}</span>
      <button
        type="button"
        className="icon-button ml-auto"
        onClick={() => dispatch({ type: 'session', patch: { lastRejection: undefined } })}
        aria-label={t`Close`}
      >
        <CloseIcon size={15} aria-hidden />
      </button>
    </div>
  )
}
