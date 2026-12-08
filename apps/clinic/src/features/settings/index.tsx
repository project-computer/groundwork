import { useEffect, useState } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { DatabaseIcon } from '@solar-icons/react/linear/database'
import { DownloadIcon } from '@solar-icons/react/linear/download'
import { Field, PageHeader, Panel } from '@/shared/ui/patterns/fields'
import { Button } from '@/shared/ui/button'
import { Input } from '@/shared/ui/input'
import { Select } from '@/shared/ui/select'
import { useClinic } from '@/app/store/store'
import { formatTime, todayKey } from '@/shared/lib/format'
import { getTheme, setTheme, subscribeTheme, THEME_CHOICES, type ThemeChoice } from '@/shared/lib/theme'
import { LOCALES, localeLabel, useLocale } from '@/shared/lib/i18n'
import { SyncPanel } from './sync-panel'
import { BackupPanel } from './backup-panel'
import { ImportPanel } from './import-panel'
import { PaymentMethodsPanel } from './payment-methods-panel'

/**
 * Settings (design-plan IA): clinic profile and basic preferences. The
 * clinic identity is shown across the workspace; preferences cover the
 * language and the theme. Export gives the clinic its records as a JSON
 * file — data portability is a free feature, never a paywall.
 */
export const SettingsView = () => {
  const { data, session, dispatch } = useClinic()
  const { t } = useLingui()
  const { locale, setLocale } = useLocale()
  const [name, setName] = useState(data.clinic.name)
  const [phone, setPhone] = useState(data.clinic.phone ?? '')
  const [email, setEmail] = useState(data.clinic.email ?? '')
  const [address, setAddress] = useState(data.clinic.address ?? '')
  const [profileNotice, setProfileNotice] = useState<string | null>(null)
  const [dataNotice, setDataNotice] = useState<string | null>(null)
  const [theme, setThemeChoice] = useState<ThemeChoice>(getTheme)
  // The topbar toggle edits the same preference; mirror its changes here.
  useEffect(() => subscribeTheme(() => setThemeChoice(getTheme())), [])

  const saveClinic = () => {
    if (!name.trim()) {
      setProfileNotice(t`The clinic name cannot be empty.`)
      document.getElementById('clinic-name')?.focus()
      return
    }
    dispatch({
      type: 'clinicUpdate',
      patch: { name: name.trim(), phone: phone.trim(), email: email.trim(), address: address.trim() },
    })
    setProfileNotice(t`Clinic profile saved.`)
  }

  const exportData = () => {
    const blob = new Blob([JSON.stringify({ format: 'vetcare-export', version: 1, exportedAt: new Date().toISOString(), state: data }, null, 2)], {
      type: 'application/json',
    })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `vetcare-export-${todayKey()}.json`
    document.body.append(anchor)
    anchor.click()
    anchor.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 0)
    dispatch({
      type: 'auditRecord',
      action: 'data.export',
      entityType: 'clinic',
      entityId: data.clinic.id,
      summary: `Exported the clinic records (${data.patients.length} patients, ${data.visits.length} visits).`,
    })
    setDataNotice(t`Records exported as JSON. Photos stay on this computer, in the app's data folder.`)
  }

  return (
    <>
      <PageHeader title={t`Settings`} description={t`Clinic profile, basic preferences and data portability.`} />
      <div className="settings-grid">
        <Panel title={t`Clinic profile`} description={t`Shown across the workspace and in exports.`}>
          <div className="form-grid">
            <Field label={t`Clinic name`} htmlFor="clinic-name">
              <Input id="clinic-name" name="clinic-name" autoComplete="organization" value={name} onChange={(event) => setName(event.target.value)} data-testid="clinic-name" />
            </Field>
            <Field label={t`Phone`} htmlFor="clinic-phone">
              <Input id="clinic-phone" name="clinic-phone" type="tel" autoComplete="tel" value={phone} onChange={(event) => setPhone(event.target.value)} />
            </Field>
            <Field label={t`Email`} htmlFor="clinic-email">
              <Input id="clinic-email" name="clinic-email" type="email" autoComplete="email" spellCheck={false} value={email} onChange={(event) => setEmail(event.target.value)} />
            </Field>
            <Field label={t`Address`} htmlFor="clinic-address">
              <Input id="clinic-address" name="clinic-address" autoComplete="street-address" value={address} onChange={(event) => setAddress(event.target.value)} />
            </Field>
          </div>
          <div className="data-actions">
            <Button type="button" data-testid="save-clinic" onClick={saveClinic}>
              <Trans>Save clinic profile</Trans>
            </Button>
            {profileNotice && (
              <span className="form-hint" role="status">
                {profileNotice}
              </span>
            )}
            {session.savedAt && (
              <span className="form-hint">
                <Trans>Last saved {formatTime(session.savedAt)}</Trans>
              </span>
            )}
          </div>
        </Panel>

        <Panel title={t`Preferences`} description={t`Applied immediately on this computer.`}>
          <div className="form-grid">
            <Field label={t`Language`} htmlFor="pref-language">
              <Select id="pref-language" name="language" value={locale} onValueChange={setLocale} aria-label={t`Language`} options={LOCALES.map((localeOption) => ({ value: localeOption, label: localeLabel[localeOption] }))} />
            </Field>
            <Field label={t`Theme`} htmlFor="pref-theme">
              <Select
                id="pref-theme"
                name="theme"
                value={theme}
                onValueChange={(next) => {
                  setThemeChoice(next)
                  setTheme(next)
                }}
                aria-label={t`Theme`}
                options={THEME_CHOICES.map((choice) => ({ value: choice, label: choice }))}
              />
            </Field>
          </div>
        </Panel>

        <Panel title={t`Data`} description={t`Your records live on this computer. Export keeps them portable.`}>
          {dataNotice && (
            <p className="form-hint" role="status">
              {dataNotice}
            </p>
          )}
          <div className="export-card">
            <div className="export-icon" aria-hidden>
              <DatabaseIcon size={20} />
            </div>
            <div>
              <strong>
                <Trans>Clinic records export</Trans>
              </strong>
              <span>
                <Trans>JSON file with patients, visits, attachments metadata, pharmacy stock and the audit trail.</Trans>
              </span>
            </div>
            <Button type="button" data-testid="export-data" onClick={exportData}>
              <DownloadIcon size={15} aria-hidden /> <Trans>Export</Trans>
            </Button>
          </div>
          <p className="form-hint">
            <Trans>
              {data.patients.length} patients · {data.visits.length} visits · {data.attachments.length} attachments · {data.stockMovements.length} stock movements stored locally.
            </Trans>
          </p>
        </Panel>

        <SyncPanel />
        <PaymentMethodsPanel />
        <BackupPanel />
        <ImportPanel />
      </div>
    </>
  )
}
