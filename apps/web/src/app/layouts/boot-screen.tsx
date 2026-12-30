import { Trans } from '@lingui/react/macro'
import { BrandMark } from '@/shared/ui/brand-mark'

/**
 * First-paint gate: shown until the persisted clinic document replaces the
 * in-memory seed. Without it every cold start briefly renders the demo clinic
 * — and on Android, where there is no sidecar to probe, that window used to
 * last several seconds.
 */
export const BootScreen = () => {
  return (
    <div className="boot-screen" role="status" aria-live="polite">
      <BrandMark />
      <span><Trans>Opening clinic…</Trans></span>
    </div>
  )
}
