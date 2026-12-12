import { useState } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { usePharmacy } from '@/app/store/pharmacy-store'
import { formatTime } from '@/shared/lib/format'
import { Button } from '@/shared/ui/button'
import { Input } from '@/shared/ui/input'
import { Field, Panel, Pill } from '@/shared/ui/patterns/fields'

/**
 * The pharmacy's own sync connection: its own server address, token and device
 * id, separate from the clinic's. The whole pharmacy document is the unit of
 * sync, and a conflict is always resolved by an explicit choice.
 */

interface FieldsProps {
  url: string
  deviceName: string
  token: string
  clinicId: string
  invalidUrl: boolean
  onUrl: (value: string) => void
  onDeviceName: (value: string) => void
  onToken: (value: string) => void
  onClinicId: (value: string) => void
}

const ConnectionFields = ({ url, deviceName, token, clinicId, invalidUrl, onUrl, onDeviceName, onToken, onClinicId }: FieldsProps) => {
  const { t } = useLingui()
  return (
    <div className="form-grid">
      <Field label={t`Sync server address`} htmlFor="pharmacy-sync-url">
        <Input id="pharmacy-sync-url" name="pharmacy-sync-url" type="url" inputMode="url" autoComplete="off" spellCheck={false} placeholder="https://sync.example.com" value={url} aria-invalid={invalidUrl || undefined} onChange={(event) => onUrl(event.target.value)} />
      </Field>
      <Field label={t`Device name`} htmlFor="pharmacy-sync-device">
        <Input id="pharmacy-sync-device" name="pharmacy-sync-device" autoComplete="off" placeholder={t`e.g. Pharmacy counter`} value={deviceName} onChange={(event) => onDeviceName(event.target.value)} />
      </Field>
      <Field label={t`Access token (optional)`} htmlFor="pharmacy-sync-token">
        <Input id="pharmacy-sync-token" name="pharmacy-sync-token" type="password" autoComplete="off" value={token} onChange={(event) => onToken(event.target.value)} />
      </Field>
      <Field label={t`Clinic ID (optional)`} htmlFor="pharmacy-sync-clinic">
        <Input id="pharmacy-sync-clinic" name="pharmacy-sync-clinic" autoComplete="off" spellCheck={false} placeholder={t`Only when the server hosts several clinics`} value={clinicId} onChange={(event) => onClinicId(event.target.value)} />
      </Field>
    </div>
  )
}

const invalidUrlRejected = (code?: string) => code === 'sync.invalid_url'

const ConnectForm = () => {
  const { session, dispatch } = usePharmacy()
  const [url, setUrl] = useState('')
  const [deviceName, setDeviceName] = useState('')
  const [token, setToken] = useState('')
  const [clinicId, setClinicId] = useState('')
  const invalidUrl = invalidUrlRejected(session.lastRejection?.code)

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        dispatch({ type: 'syncConfigure', url, deviceName, token, clinicId })
      }}
    >
      <ConnectionFields url={url} deviceName={deviceName} token={token} clinicId={clinicId} invalidUrl={invalidUrl} onUrl={setUrl} onDeviceName={setDeviceName} onToken={setToken} onClinicId={setClinicId} />
      {invalidUrl && (
        <p className="form-hint is-bad" role="alert">
          {session.lastRejection?.message}
        </p>
      )}
      <p className="form-hint">
        <Trans>Connecting uploads this pharmacy's records. If the server already holds another copy, you will be asked which one to keep — nothing is merged silently.</Trans>
      </p>
      <div className="data-actions">
        <Button type="submit" data-testid="pharmacy-sync-connect">
          <Trans>Connect</Trans>
        </Button>
      </div>
    </form>
  )
}

const ConnectedPanel = () => {
  const { data, session, dispatch } = usePharmacy()
  const config = session.syncConfig
  const [url, setUrl] = useState(config?.url ?? '')
  const [deviceName, setDeviceName] = useState(config?.deviceName ?? '')
  const [token, setToken] = useState(config?.token ?? '')
  const [clinicId, setClinicId] = useState(config?.clinicId ?? '')
  const invalidUrl = invalidUrlRejected(session.lastRejection?.code)
  if (!config) return null
  const busy = session.syncStatus === 'syncing'

  const status =
    session.syncStatus === 'conflict' ? (
      <Pill tone="bad" dot><Trans>Sync conflict</Trans></Pill>
    ) : session.syncStatus === 'revoked' ? (
      <Pill tone="bad" dot><Trans>Device revoked</Trans></Pill>
    ) : session.syncStatus === 'failed' || session.syncStatus === 'offline' ? (
      <Pill tone="bad" dot><Trans>Sync failed</Trans></Pill>
    ) : session.syncStatus === 'syncing' ? (
      <Pill tone="muted" dot><Trans>Syncing…</Trans></Pill>
    ) : session.syncStatus === 'pending' ? (
      <Pill tone="info" dot><Trans>Sync pending</Trans></Pill>
    ) : (
      <Pill tone="ok" dot><Trans>Up to date</Trans></Pill>
    )

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {status}
        {session.serverVersion !== undefined && <span className="form-hint"><Trans>Server version {session.serverVersion}</Trans></span>}
        {session.syncedAt && <span className="form-hint"><Trans>Last synced {formatTime(session.syncedAt)}</Trans></span>}
        {session.syncDirty && session.syncStatus !== 'conflict' && <span className="form-hint"><Trans>Changes on this device are waiting to sync.</Trans></span>}
      </div>

      {session.syncStatus === 'conflict' && session.syncConflict && (
        <div className="flex flex-col gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3" role="alert">
          <strong className="text-sm"><Trans>Another device changed the pharmacy data.</Trans></strong>
          <p className="text-xs text-muted-foreground"><Trans>Nothing is merged automatically. Choose which copy to keep.</Trans></p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" onClick={() => dispatch({ type: 'syncResolve', choice: 'local' })}>
              <Trans>Keep this device's version</Trans>
            </Button>
            <Button variant="outline" type="button" disabled={!session.syncConflict.document} onClick={() => dispatch({ type: 'syncResolve', choice: 'server' })}>
              <Trans>Use the other device's version</Trans>
            </Button>
          </div>
        </div>
      )}

      {session.syncStatus === 'revoked' && (
        <p className="form-hint"><Trans>This device was revoked by an administrator. Its records stay here, but it can no longer sync.</Trans></p>
      )}
      {(session.syncStatus === 'failed' || session.syncStatus === 'offline') && (
        <p className="form-hint">{session.syncError ?? <Trans>The server could not be reached. Changes are kept on this device and retried.</Trans>}</p>
      )}

      <div className="data-actions">
        <Button type="button" onClick={() => dispatch({ type: 'syncRequest' })} disabled={busy || session.syncStatus === 'revoked'} data-testid="pharmacy-sync-now">
          <Trans>Sync now</Trans>
        </Button>
        <Button variant="outline" type="button" onClick={() => dispatch({ type: 'syncDisable' })} data-testid="pharmacy-sync-disable">
          <Trans>Turn off sync</Trans>
        </Button>
      </div>

      <form
        onSubmit={(event) => {
          event.preventDefault()
          dispatch({ type: 'syncConfigure', url, deviceName, token, clinicId })
        }}
      >
        <h3 className="form-section-title"><Trans>Connection</Trans></h3>
        <ConnectionFields url={url} deviceName={deviceName} token={token} clinicId={clinicId} invalidUrl={invalidUrl} onUrl={setUrl} onDeviceName={setDeviceName} onToken={setToken} onClinicId={setClinicId} />
        <div className="data-actions">
          <Button type="submit" variant="outline"><Trans>Save connection</Trans></Button>
        </div>
      </form>

      <p className="form-hint">
        <Trans>Sync shares this pharmacy document with its own server tenant. The clinic's records are a separate document and are never included. This device is {session.syncDeviceId ?? data.pharmacy.id}.</Trans>
      </p>
    </div>
  )
}

export const PharmacySyncPanel = () => {
  const { session } = usePharmacy()
  const { t } = useLingui()
  return (
    <Panel title={t`Synchronization`} description={t`Share this pharmacy document between the computers at the counter.`}>
      {session.syncConfig ? <ConnectedPanel /> : <ConnectForm />}
    </Panel>
  )
}
