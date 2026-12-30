import { useState } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { useClinic, useSyncDevices, useSyncEnrolment } from '@/app/store/store'
import { formatDate, formatTime } from '@/shared/lib/format'
import { Button } from '@/shared/ui/button'
import { Input } from '@/shared/ui/input'
import { DataTable } from '@/shared/ui/patterns/data-table'
import { Field, Panel, Pill } from '@/shared/ui/patterns/fields'

/**
 * Settings → Synchronization. Clinical records (owners, patients, visits and
 * attachments) sync per entity through a device-scoped token. Pharmacy and
 * billing stay local-only (ADR-0051).
 */

interface EnrolFieldsProps {
  idPrefix: string
  url: string
  deviceName: string
  enrolmentToken: string
  onUrl: (value: string) => void
  onDeviceName: (value: string) => void
  onEnrolmentToken: (value: string) => void
}

const EnrolFields = ({ idPrefix, url, deviceName, enrolmentToken, onUrl, onDeviceName, onEnrolmentToken }: EnrolFieldsProps) => {
  const { t } = useLingui()
  return (
    <div className="form-grid">
      <Field label={t`Sync server address`} htmlFor={`${idPrefix}-url`}>
        <Input
          id={`${idPrefix}-url`}
          name={`${idPrefix}-url`}
          type="url"
          inputMode="url"
          autoComplete="off"
          spellCheck={false}
          placeholder="https://sync.example.com"
          value={url}
          onChange={(event) => onUrl(event.target.value)}
        />
      </Field>
      <Field label={t`Device name`} htmlFor={`${idPrefix}-device-name`}>
        <Input
          id={`${idPrefix}-device-name`}
          name={`${idPrefix}-device-name`}
          autoComplete="off"
          placeholder={t`e.g. Front desk`}
          value={deviceName}
          onChange={(event) => onDeviceName(event.target.value)}
        />
      </Field>
      <Field label={t`Enrolment token`} htmlFor={`${idPrefix}-enrolment-token`}>
        <Input
          id={`${idPrefix}-enrolment-token`}
          name={`${idPrefix}-enrolment-token`}
          type="password"
          autoComplete="off"
          value={enrolmentToken}
          onChange={(event) => onEnrolmentToken(event.target.value)}
        />
      </Field>
    </div>
  )
}

/** First-time connection: exchange the clinic enrolment token for this device's own token. */
const EnrolForm = () => {
  const { busy, enrol } = useSyncEnrolment()
  const [url, setUrl] = useState('')
  const [deviceName, setDeviceName] = useState('')
  const [enrolmentToken, setEnrolmentToken] = useState('')
  const [error, setError] = useState<string | null>(null)

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        setError(null)
        void enrol({ url, deviceName, enrolmentToken }).then((result) => {
          if (!result.ok) setError(result.message ?? 'Enrolment failed.')
        })
      }}
    >
      <EnrolFields
        idPrefix="sync"
        url={url}
        deviceName={deviceName}
        enrolmentToken={enrolmentToken}
        onUrl={setUrl}
        onDeviceName={setDeviceName}
        onEnrolmentToken={setEnrolmentToken}
      />
      {error && (
        <p className="form-hint is-bad" role="alert">
          {error}
        </p>
      )}
      <p className="form-hint">
        <Trans>
          Enrolment gives this browser its own revocable device token. Records saved on this device are queued and sent as individual changes once enrolled.
        </Trans>
      </p>
      <div className="data-actions">
        <Button type="submit" disabled={busy} data-testid="sync-connect">
          <Trans>Connect this device</Trans>
        </Button>
      </div>
    </form>
  )
}

/** Re-enrol after a device was revoked or its token stopped working. */
const ReconnectForm = () => {
  const { session } = useClinic()
  const { t } = useLingui()
  const { busy, enrol } = useSyncEnrolment()
  const [enrolmentToken, setEnrolmentToken] = useState('')
  const [error, setError] = useState<string | null>(null)
  const config = session.syncConfig
  if (!config) return null

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        setError(null)
        void enrol({ url: config.url, deviceName: config.deviceName, enrolmentToken }).then((result) => {
          if (result.ok) setEnrolmentToken('')
          else setError(result.message ?? 'Enrolment failed.')
        })
      }}
    >
      <h3 className="form-section-title">
        <Trans>Reconnect this device</Trans>
      </h3>
      <p className="form-hint">
        <Trans>Ask the clinic administrator for the clinic's current enrolment token, then connect this device again.</Trans>
      </p>
      <Field label={t`Enrolment token`} htmlFor="sync-reconnect-token">
        <Input
          id="sync-reconnect-token"
          name="sync-reconnect-token"
          type="password"
          autoComplete="off"
          value={enrolmentToken}
          onChange={(event) => setEnrolmentToken(event.target.value)}
        />
      </Field>
      {error && (
        <p className="form-hint is-bad" role="alert">
          {error}
        </p>
      )}
      <div className="data-actions">
        <Button type="submit" disabled={busy} data-testid="sync-reconnect">
          <Trans>Reconnect this device</Trans>
        </Button>
      </div>
    </form>
  )
}

/** Every computer allowed to write this clinic's records. */
const DevicesSection = () => {
  const { session } = useClinic()
  const { t } = useLingui()
  const { devices, notice, revoke } = useSyncDevices()
  const [confirming, setConfirming] = useState<string | null>(null)

  return (
    <div className="flex flex-col gap-2">
      <h3 className="form-section-title">
        <Trans>Devices</Trans>
      </h3>
      <span className="form-hint">
        <Trans>This device</Trans> <code>{session.syncDeviceId}</code>
      </span>
      {devices === null ? (
        <p className="form-hint">
          <Trans>The device list could not be loaded. Check the connection and sync again.</Trans>
        </p>
      ) : devices.length === 0 ? (
        <p className="empty-state">
          <Trans>No device has enrolled yet.</Trans>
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

/** Status and device management once this browser is enrolled. */
const ConnectedPanel = () => {
  const { session, dispatch } = useClinic()
  const { t } = useLingui()
  const config = session.syncConfig
  const [deviceName, setDeviceName] = useState(config?.deviceName ?? '')
  const [savingName, setSavingName] = useState(false)
  if (!config) return null
  const busy = session.syncStatus === 'syncing'
  const rejected = session.syncRejected?.length ?? 0

  const pill =
    session.syncStatus === 'conflict' ? (
      <Pill tone="bad" dot>
        <Trans>Needs review</Trans>
      </Pill>
    ) : session.syncStatus === 'revoked' ? (
      <Pill tone="bad" dot>
        <Trans>Reconnect required</Trans>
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
        {session.serverVersion !== undefined && session.serverVersion > 0 && (
          <span className="form-hint">
            <Trans>Change cursor {session.serverVersion}</Trans>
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

      {rejected > 0 && (
        <p className="form-hint">
          <Trans>{rejected} refused changes need review before they are cleared. See the banner at the top of the page.</Trans>
        </p>
      )}
      {session.syncStatus === 'revoked' && (
        <p className="form-hint">
          <Trans>This device was revoked or its token is no longer accepted. Its records stay on this computer. Reconnect with a fresh enrolment token to sync again.</Trans>
        </p>
      )}
      {(session.syncStatus === 'failed' || session.syncStatus === 'offline') && (
        <p className="form-hint">
          {session.syncError ??
            (session.syncStatus === 'offline'
              ? t`This device is offline. Changes are kept here and sent when the connection returns.`
              : t`The server could not be reached. Changes are kept on this device and retried.`)}
        </p>
      )}

      {session.syncStatus === 'revoked' && <ReconnectForm />}

      <div className="data-actions">
        <Button
          type="button"
          onClick={() => dispatch({ type: 'syncRequest' })}
          disabled={busy || session.syncStatus === 'revoked'}
          data-testid="sync-now"
        >
          <Trans>Sync now</Trans>
        </Button>
        <Button variant="outline" type="button" onClick={() => dispatch({ type: 'syncDisable' })} data-testid="sync-disable">
          <Trans>Turn off sync</Trans>
        </Button>
      </div>

      <form
        onSubmit={(event) => {
          event.preventDefault()
          dispatch({ type: 'syncConfigure', url: config.url, deviceName, token: config.token, clinicId: config.clinicId, deviceId: config.deviceId })
          setSavingName(false)
        }}
      >
        <h3 className="form-section-title">
          <Trans>This device</Trans>
        </h3>
        <div className="flex flex-wrap items-end gap-2">
          <Field label={t`Device name`} htmlFor="sync-device-name">
            <Input
              id="sync-device-name"
              name="sync-device-name"
              autoComplete="off"
              value={deviceName}
              onChange={(event) => {
                setDeviceName(event.target.value)
                setSavingName(true)
              }}
            />
          </Field>
          <Button type="submit" variant="outline" disabled={!savingName} data-testid="sync-save-device-name">
            <Trans>Save name</Trans>
          </Button>
        </div>
        <p className="form-hint">
          <Trans>Connected to</Trans> <code>{config.url}</code>
          {config.clinicId && (
            <>
              {' · '}
              <Trans>Clinic</Trans> <code>{config.clinicId}</code>
            </>
          )}
        </p>
      </form>

      <DevicesSection />
      <p className="form-hint">
        <Trans>
          Turning sync off keeps every record on this computer. Clinical changes sync per record after they are saved; pharmacy and billing stay local-only.
        </Trans>
      </p>
    </div>
  )
}

const SyncPanelBody = () => {
  const { session } = useClinic()
  return session.syncConfig ? <ConnectedPanel /> : <EnrolForm />
}

export const SyncPanel = () => {
  const { t } = useLingui()
  return (
    <Panel title={t`Synchronization`} description={t`Share clinical records between the computers in the clinic.`}>
      <SyncPanelBody />
    </Panel>
  )
}
