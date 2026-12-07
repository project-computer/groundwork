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
 * / failed — and never claims a save that has not happened.
 */
export const SaveStatus = () => {
  const { session } = useClinic()
  if (session.saveStatus === 'failed') {
    return (
      <Pill tone="bad" dot>
        <DangerTriangleIcon size={12} />
        <Trans>Save failed</Trans>
      </Pill>
    )
  }
  if (session.saveStatus === 'saving') {
    return (
      <Pill tone="muted" dot>
        <LoaderIcon size={12} className="animate-spin" />
        <Trans>Saving…</Trans>
      </Pill>
    )
  }
  if (session.saveStatus === 'saved' && session.savedAt) {
    return (
      <Pill tone="ok" dot>
        <CheckIcon size={12} />
        <Trans>Saved {formatTime(session.savedAt)}</Trans>
      </Pill>
    )
  }
  return (
    <Pill tone="info" dot>
      <CloudOffIcon size={12} />
      <Trans>Local data</Trans>
    </Pill>
  )
}
