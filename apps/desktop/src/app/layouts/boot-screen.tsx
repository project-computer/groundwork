import { PawPrintIcon } from '@solar-icons/react/linear/paw-print'
import { Trans } from '@lingui/react/macro'

export const BootScreen = () => {
  return (
    <div className="boot-screen" role="status" aria-live="polite">
      <div className="brand-mark" aria-hidden>
        <PawPrintIcon size={20} />
      </div>
      <span><Trans>Opening clinic…</Trans></span>
    </div>
  )
}
