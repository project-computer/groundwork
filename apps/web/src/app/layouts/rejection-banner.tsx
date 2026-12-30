import { useLingui } from '@lingui/react/macro'
import { useClinic } from '@/app/store/store'
import { AlertBanner } from '@/shared/ui/patterns/alert-banner'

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
    <AlertBanner
      tone="warning"
      className="mt-3 mx-6"
      onDismiss={() => dispatch({ type: 'session', patch: { lastRejection: undefined } })}
      dismissLabel={t`Close`}
    >
      {session.lastRejection.message}
    </AlertBanner>
  )
}
