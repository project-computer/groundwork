import { CloseIcon } from '@solar-icons/react/linear/close'
import { DangerTriangleIcon } from '@solar-icons/react/linear/danger-triangle'
import { Trans, useLingui } from '@lingui/react/macro'
import { useClinic } from '@/app/store/store'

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
    <div
      className="flex items-start gap-2.5 mt-3 mx-6 px-3.5 py-2.5 border border-destructive/50 rounded-xl bg-destructive/10 text-foreground"
      role="alert"
    >
      <span className="inline-flex mt-0.5 text-destructive">
        <DangerTriangleIcon size={16} aria-hidden />
      </span>
      <div>
        <strong className="block text-[13px] font-bold"><Trans>Changes are not being saved to this computer</Trans></strong>
        <span className="text-xs text-muted-foreground">
          {session.saveError} — <Trans>check free disk space before continuing. Your latest changes are still in this window.</Trans>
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
  )
}
