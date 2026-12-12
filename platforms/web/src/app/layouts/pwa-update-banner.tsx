import { useEffect, useState } from 'react'
import { Trans } from '@lingui/react/macro'
import { registerServiceWorker } from '@/shared/lib/pwa'
import { Button } from '@/shared/ui/button'

/**
 * The web shell's "new version" notice. It appears only when an installed
 * service worker is waiting; applying it flushes a pending save (the store's
 * pagehide handler), lets the worker take over and reloads once it controls
 * the page.
 */
export const PwaUpdateBanner = () => {
  const [apply, setApply] = useState<(() => void) | null>(null)

  useEffect(
    () => registerServiceWorker({ onUpdateReady: (run) => setApply(() => run) }),
    [],
  )

  if (!apply) return null
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed right-4 bottom-4 z-50 flex w-72 flex-col gap-2 rounded-lg border bg-card p-3 shadow-lg"
    >
      <p className="text-sm font-medium">
        <Trans>A new version of VetCare is ready.</Trans>
      </p>
      <p className="text-xs leading-relaxed text-muted-foreground text-pretty">
        <Trans>A pending save is flushed before the page reloads.</Trans>
      </p>
      <Button size="sm" onClick={apply}>
        <Trans>Refresh now</Trans>
      </Button>
    </div>
  )
}
