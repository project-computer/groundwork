import { useState } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { useClinic, useSyncDevices } from '@/app/store/store'
import { formatDate, formatTime } from '@/shared/lib/format'
import { Button } from '@/shared/ui/button'
import { Input } from '@/shared/ui/input'
import { DataTable } from '@/shared/ui/patterns/data-table'
import { Field, Panel, Pill } from '@/shared/ui/patterns/fields'

/**
 * Settings → Synchronization. One clinic document shared by every computer:
 * each device saves locally first and then offers its change to the server.
 * The status shown here is what the server acknowledged, never the local save.
 */

interface ConnectionFieldsProps {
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

const ConnectionFields = ({ url, deviceName, token, clinicId, invalidUrl, onUrl, onDeviceName, onToken, onClinicId }: ConnectionFieldsProps) => {
  const { t } = useLingui()
  return (
    <div className="form-grid">
      <Field label={t`Sync server address`} htmlFor="sync-url">
        <Input
          id="sync-url"
          name="sync-url"
          type="url"
          inputMode="url"
          autoComplete="off"
          spellCheck={false}
          placeholder="https://sync.example.com"
          value={url}
          aria-invalid={invalidUrl || undefined}
          aria-describedby={invalidUrl ? 'sync-url-error' : undefined}
          onChange={(event) => onUrl(event.target.value)}
        />
      </Field>
      <Field label={t`Device name`} htmlFor="sync-device-name">
        <Input id="sync-device-name" name="sync-device-name" autoComplete="off" placeholder={t`e.g. Front desk`} value={deviceName} onChange={(event) => onDeviceName(event.target.value)} />
      </Field>
      <Field label={t`Access token (optional)`} htmlFor="sync-token">
        <Input id="sync-token" name="sync-token" type="password" autoComplete="off" value={token} onChange={(event) => onToken(event.target.value)} />
      </Field>
      <Field label={t`Clinic ID (optional)`} htmlFor="sync-clinic-id">
        <Input
          id="sync-clinic-id"
          name="sync-clinic-id"
          autoComplete="off"
          spellCheck={false}
          placeholder={t`Only when the server hosts several clinics`}
          value={clinicId}
          onChange={(event) => onClinicId(event.target.value)}
        />
      </Field>
    </div>
  )
}

const invalidUrlRejected = (code?: string) => code === 'sync.invalid_url'

/** The connection form shown while sync is off. */
const ConnectForm = () => {
  const { session, dispatch } = useClinic()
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
        <p id="sync-url-error" className="form-hint is-bad" role="alert">
          {session.lastRejection?.message}
        </p>
      )}
      <p className="form-hint">
        <Trans>Connecting uploads this device's records. If the server already holds another device's copy, you will be asked which one to keep — nothing is merged silently.</Trans>
      </p>
      <div className="data-actions">
        <Button type="submit" data-testid="sync-connect">
          <Trans>Connect</Trans>
        </Button>
      </div>
    </form>
  )
}

/** Every computer allowed to write this clinic document. */
const DevicesSection = () => {
  const { session } = useClinic()
  const { t } = useLingui()
  const { devices, notice, revoke, register, registrationError } = useSyncDevices()
  const [confirming, setConfirming] = useState<string | null>(null)

  return (
    <div className="flex flex-col gap-2">
      <h3 className="form-section-title">
        <Trans>Devices</Trans>
      </h3>
      <div className="flex flex-wrap items-center gap-2">
        <span className="form-hint">
          <Trans>Device</Trans> <code>{session.syncDeviceId}</code>
        </span>
        <Button size="sm" variant="outline" type="button" onClick={() => void register()} data-testid="sync-register-device">
          <Trans>Register this device</Trans>
        </Button>
      </div>
      {notice === 'registered' && (
        <p className="form-hint" role="status">
          <Trans>This device now has its own token.</Trans>
        </p>
      )}
      {notice === 'register-failed' && (
        <p className="form-hint is-bad" role="alert">
          {registrationError ?? <Trans>The server could not be reached. Changes are kept on this device and retried.</Trans>}
        </p>
      )}
      {devices === null ? (
        <p className="form-hint">
          <Trans>The device list could not be loaded. Check the connection and sync again.</Trans>
        </p>
      ) : devices.length === 0 ? (
        <p className="empty-state">
          <Trans>No device has synced yet.</Trans>
        </p>
      ) : (
        <DataTable className="devices-table" columns={[t`Device`, t`Last seen`, t`Status`, t`Access`]}>
          {devices.map((device) => {
            const mine = device.deviceId === session.syncDeviceId
            return (
              <div key={device.deviceId} role="row" className="table-row">
                <span role="cell" className="cell-stack">
                  <strong>{device.name}</strong>
                  {mine && (
                    <span className="cell-sub">
                      <Trans>This device</Trans>
                    </span>
                  )}
                </span>
                <span role="cell">
                  {formatDate(device.lastSeenAt)} · {formatTime(device.lastSeenAt)}
                </span>
                <span role="cell">
                  {device.revoked ? (
                    <Pill tone="bad">
                      <Trans>Revoked</Trans>
                    </Pill>
                  ) : (
                    <Pill tone={mine ? 'info' : 'muted'}>
                      <Trans>Allowed</Trans>
                    </Pill>
                  )}
                </span>
                <span role="cell">
                  {mine ||
                    (device.revoked ? null : confirming === device.deviceId ? (
                      <span className="flex flex-wrap items-center gap-2">
                        <Button
                          size="sm"
                          variant="destructive"
                          type="button"
                          onClick={() => {
                            void revoke(device.deviceId)
                            setConfirming(null)
                          }}
                        >
                          <Trans>Confirm revoke</Trans>
                        </Button>
                        <Button size="sm" variant="ghost" type="button" onClick={() => setConfirming(null)}>
                          <Trans>Cancel</Trans>
                        </Button>
                      </span>
                    ) : (
                      <Button size="sm" variant="outline" type="button" onClick={() => setConfirming(device.deviceId)}>
                        <Trans>Revoke…</Trans>
                      </Button>
                    ))}
                </span>
              </div>
            )
          })}
        </DataTable>
      )}
      {notice === 'revoked' && (
        <p className="form-hint" role="status">
          <Trans>Device revoked. Its records stay on that computer, but it can no longer sync.</Trans>
        </p>
      )}
      {notice === 'failed' && (
        <p className="form-hint is-bad" role="alert">
          <Trans>The device could not be revoked. Try again.</Trans>
        </p>
      )}
      <p className="form-hint">
        <Trans>Revoking blocks a device from the server. It does not delete the records stored on it, and it cannot be undone.</Trans>
      </p>
    </div>
  )
}

/** Status, connection and device management once a server is configured. */
const ConnectedPanel = () => {
  const { session, dispatch } = useClinic()
  const { t } = useLingui()
  const config = session.syncConfig
  const [url, setUrl] = useState(config?.url ?? '')
  const [deviceName, setDeviceName] = useState(config?.deviceName ?? '')
  const [token, setToken] = useState(config?.token ?? '')
  const [clinicId, setClinicId] = useState(config?.clinicId ?? '')
  // Registering this device replaces the administrator token in the store.
  // Adjust the form field during render (the React pattern for state derived
  // from props) so saving the form cannot write the old token back.
  const [savedToken, setSavedToken] = useState(config?.token)
  if (config && config.token !== savedToken) {
    setSavedToken(config.token)
    setToken(config.token ?? '')
  }
  if (!config) return null
  const invalidUrl = invalidUrlRejected(session.lastRejection?.code)
  const busy = session.syncStatus === 'syncing'

  const pill =
    session.syncStatus === 'conflict' ? (
      <Pill tone="bad" dot>
        <Trans>Sync conflict</Trans>
      </Pill>
    ) : session.syncStatus === 'revoked' ? (
      <Pill tone="bad" dot>
        <Trans>Device revoked</Trans>
      </Pill>
    ) : session.syncStatus === 'failed' || session.syncStatus === 'offline' ? (
      <Pill tone="bad" dot>
        <Trans>Sync failed</Trans>
      </Pill>
    ) : session.syncStatus === 'syncing' ? (
      <Pill tone="muted" dot>
        <Trans>Syncing…</Trans>
      </Pill>
    ) : session.syncStatus === 'pending' ? (
      <Pill tone="info" dot>
        <Trans>Sync pending</Trans>
      </Pill>
    ) : (
      <Pill tone="ok" dot>
        <Trans>Up to date</Trans>
      </Pill>
    )

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {pill}
        {session.serverVersion !== undefined && (
          <span className="form-hint">
            <Trans>Server version {session.serverVersion}</Trans>
          </span>
        )}
        {session.syncedAt && (
          <span className="form-hint">
            <Trans>Last synced {formatTime(session.syncedAt)}</Trans>
          </span>
        )}
        {session.syncDirty && session.syncStatus !== 'conflict' && (
          <span className="form-hint">
            <Trans>Changes on this device are waiting to sync.</Trans>
          </span>
        )}
      </div>

      {session.syncStatus === 'conflict' && (
        <p className="form-hint">
          <Trans>Another device changed the data. Choose which copy to keep in the banner at the top of the page.</Trans>
        </p>
      )}
      {session.syncStatus === 'revoked' && (
        <p className="form-hint">
          <Trans>This device was revoked by an administrator. Its records stay on this computer, but it can no longer sync. Turning sync off stops the retries.</Trans>
        </p>
      )}
      {(session.syncStatus === 'failed' || session.syncStatus === 'offline') && (
        <p className="form-hint">
          {session.syncError ?? (session.syncStatus === 'offline' ? t`This device is offline. Changes are kept here and sent when the connection returns.` : t`The server could not be reached. Changes are kept on this device and retried.`)}
        </p>
      )}

      <div className="data-actions">
        <Button type="button" onClick={() => dispatch({ type: 'syncRequest' })} disabled={busy || session.syncStatus === 'revoked'} data-testid="sync-now">
          <Trans>Sync now</Trans>
        </Button>
        <Button variant="outline" type="button" onClick={() => dispatch({ type: 'syncDisable' })} data-testid="sync-disable">
          <Trans>Turn off sync</Trans>
        </Button>
      </div>

      <form
        onSubmit={(event) => {
          event.preventDefault()
          dispatch({ type: 'syncConfigure', url, deviceName, token, clinicId })
        }}
      >
        <h3 className="form-section-title">
          <Trans>Connection</Trans>
        </h3>
        <ConnectionFields url={url} deviceName={deviceName} token={token} clinicId={clinicId} invalidUrl={invalidUrl} onUrl={setUrl} onDeviceName={setDeviceName} onToken={setToken} onClinicId={setClinicId} />
        {invalidUrl && (
          <p id="sync-url-error" className="form-hint is-bad" role="alert">
            {session.lastRejection?.message}
          </p>
        )}
        <div className="data-actions">
          <Button type="submit" variant="outline">
            <Trans>Save connection</Trans>
          </Button>
        </div>
      </form>

      <DevicesSection />
      <p className="form-hint">
        <Trans>Turning sync off keeps every record on this computer. Each computer saves locally first; the server only ever holds whole copies, so two computers never merge stock quantities on their own.</Trans>
      </p>
    </div>
  )
}

const SyncPanelBody = () => {
  const { session } = useClinic()
  return session.syncConfig ? <ConnectedPanel /> : <ConnectForm />
}

export const SyncPanel = () => {
  const { t } = useLingui()
  return (
    <Panel title={t`Synchronization`} description={t`Share one clinic document between the computers in the clinic.`}>
      <SyncPanelBody />
    </Panel>
  )
}
