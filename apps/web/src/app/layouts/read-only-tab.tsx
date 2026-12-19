import { Trans } from '@lingui/react/macro'
import { PawPrintIcon } from '@solar-icons/react/linear/paw-print'
import { Button } from '@/shared/ui/button'

/**
 * A second tab of the web build. Only one tab may write the document (see
 * `tab-lease.ts`); this one waits read-only and becomes the app automatically
 * when the writing tab closes.
 */
export const ReadOnlyTab = () => (
  <div className="boot-screen">
    <div className="brand-mark" aria-hidden>
      <PawPrintIcon size={20} />
    </div>
    <div className="flex max-w-sm flex-col items-center gap-2 px-6 text-center">
      <h1 className="text-sm font-semibold text-foreground">
        <Trans>VetCare is open in another tab</Trans>
      </h1>
      <p className="text-xs leading-relaxed text-muted-foreground text-pretty">
        <Trans>
          This tab is read-only so two tabs cannot overwrite each other’s work. It becomes active
          automatically when the other tab closes.
        </Trans>
      </p>
      <Button variant="outline" size="sm" onClick={() => window.location.reload()}>
        <Trans>Check again</Trans>
      </Button>
    </div>
  </div>
)
