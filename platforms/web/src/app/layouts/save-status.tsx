import { Trans } from '@lingui/react/macro'
import { CheckIcon } from '@solar-icons/react/linear/check'
import { CloudOffIcon } from '@solar-icons/react/linear/cloud-off'
import { DangerTriangleIcon } from '@solar-icons/react/linear/danger-triangle'
import { LoaderIcon } from '@solar-icons/react/linear/loader'
import { useClinic } from '@/app/store/store'
import { formatTime } from '@/shared/lib/format'
import { Pill } from '@/shared/ui/patterns/fields'

/**
 * Honest persistence feedback in the topbar (design-plan §7): the label
 * tracks the real save lifecycle — nothing changed / saving / saved at time
 * / failed — and never claims a save that has not happened. It is a live
 * region so the transitions are announced, not only drawn.
 */
export const SaveStatus = () => {
  const { session } = useClinic()
  const status =
    session.saveStatus === 'failed' ? (
      <Pill tone="bad" dot>
        <DangerTriangleIcon size={12} aria-hidden />
        <Trans>Save failed</Trans>
      </Pill>
    ) : session.saveStatus === 'saving' ? (
      <Pill tone="muted" dot>
        <LoaderIcon size={12} className="animate-spin" aria-hidden />
        <Trans>Saving…</Trans>
      </Pill>
    ) : session.saveStatus === 'saved' && session.savedAt ? (
      <Pill tone="ok" dot>
        <CheckIcon size={12} aria-hidden />
        <Trans>Saved {formatTime(session.savedAt)}</Trans>
      </Pill>
    ) : (
      <Pill tone="info" dot>
        <CloudOffIcon size={12} aria-hidden />
        <Trans>Local data</Trans>
      </Pill>
    )
  return (
    <span role="status" aria-live="polite" aria-atomic="true">
      {status}
    </span>
  )
}
