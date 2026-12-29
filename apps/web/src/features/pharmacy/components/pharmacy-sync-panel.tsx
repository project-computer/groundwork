import { Trans, useLingui } from '@lingui/react/macro'
import { Panel } from '@/shared/ui/patterns/fields'

/**
 * Pharmacy and billing are local-only at go-live (ADR-0049). The panel keeps
 * the settings surface honest instead of offering a sync connection that
 * would not carry billing records.
 */
export const PharmacySyncPanel = () => {
  const { t } = useLingui()
  return (
    <Panel title={t`Synchronization`} description={t`Pharmacy and billing records stay on this computer.`}>
      <p className="form-hint">
        <Trans>
          Pharmacy, stock, dispensing and billing are local-only in this release. They are saved on this computer and are not sent to the clinic
          sync server. Clinical records (owners, patients, visits and attachments) sync from the clinic workspace.
        </Trans>
      </p>
    </Panel>
  )
}
