import { Trans } from '@lingui/react/macro'
import { CloudOff, Check, LoaderCircle, TriangleAlert } from 'lucide-react'
import { useClinic } from '@/lib/vet/store'
import { formatTime } from '@/lib/vet/format'
import { Pill } from '@/components/patterns/fields'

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
        <TriangleAlert size={12} />
        <Trans>Save failed</Trans>
      </Pill>
    )
  }
  if (session.saveStatus === 'saving') {
    return (
      <Pill tone="muted" dot>
        <LoaderCircle size={12} className="animate-spin" />
        <Trans>Saving…</Trans>
      </Pill>
    )
  }
  if (session.saveStatus === 'saved' && session.savedAt) {
    return (
      <Pill tone="ok" dot>
        <Check size={12} />
        <Trans>Saved {formatTime(session.savedAt)}</Trans>
      </Pill>
    )
  }
  return (
    <Pill tone="info" dot>
      <CloudOff size={12} />
      <Trans>Local data</Trans>
    </Pill>
  )
}
