import { useEffect, useState } from 'react'
import { msg } from '@lingui/core/macro'
import { Trans, useLingui } from '@lingui/react/macro'
import { CalendarIcon } from '@solar-icons/react/linear/calendar'
import { CheckCircleIcon } from '@solar-icons/react/linear/check-circle'
import { DocumentTextIcon } from '@solar-icons/react/linear/document-text'
import { MonitorIcon } from '@solar-icons/react/linear/monitor'
import { MoonIcon } from '@solar-icons/react/linear/moon'
import { StethoscopeIcon } from '@solar-icons/react/linear/stethoscope'
import { SunIcon } from '@solar-icons/react/linear/sun'
import { BrandMark } from '@/shared/ui/brand-mark'
import { Field } from '@/shared/ui/patterns/fields'
import { Button } from '@/shared/ui/button'
import { Input } from '@/shared/ui/input'
import { useClinic } from '@/app/store/store'
import { prefersFinePointer } from '@/shared/lib/utils'
import { getTheme, setTheme, subscribeTheme, THEME_CHOICES, themeIsLocked, type ThemeChoice } from '@/shared/lib/theme'

const themeIcon: Record<ThemeChoice, typeof SunIcon> = {
  light: SunIcon,
  dark: MoonIcon,
  system: MonitorIcon,
}

const themeName = {
  light: msg`light`,
  dark: msg`dark`,
  system: msg`system`,
} as const

/** System / light / dark segmented control shown on the first-run screen. */
const OnboardingTheme = () => {
  const { t, i18n } = useLingui()
  const [theme, setThemeChoice] = useState<ThemeChoice>(() => getTheme())
  useEffect(() => subscribeTheme(() => setThemeChoice(getTheme())), [])
  // Mobile builds follow the system theme (issue 0004) - no control to offer.
  if (themeIsLocked()) return null
  return (
    <div className="onboarding-theme" role="group" aria-label={t`Theme`}>
      {THEME_CHOICES.map((choice) => {
        const Icon = themeIcon[choice]
        return (
          <button
            key={choice}
            type="button"
            title={i18n._(themeName[choice])}
            aria-label={i18n._(themeName[choice])}
            aria-pressed={theme === choice}
            onClick={() => {
              setTheme(choice)
              setThemeChoice(choice)
            }}
          >
            <Icon size={16} aria-hidden />
          </button>
        )
      })}
    </div>
  )
}

/**
 * First run (issue 0006): the only thing the clinic must provide before the
 * app is usable is its own identity - name, contact, address. Everything
 * else keeps a working default and is editable later in Settings.
 *
 * Layout follows a calm two-column welcome screen: a plain medical-green
 * brand panel with the mascot and three product highlights beside the form.
 */
export const Onboarding = () => {
  const { dispatch } = useClinic()
  const { t } = useLingui()
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [address, setAddress] = useState('')
  const [error, setError] = useState<string | null>(null)

  const start = () => {
    if (!name.trim()) {
      setError(t`Give the clinic a name to continue.`)
      document.getElementById('onboarding-name')?.focus()
      return
    }
    dispatch({
      type: 'clinicUpdate',
      patch: { name: name.trim(), phone: phone.trim(), address: address.trim(), setupComplete: true },
    })
  }

  const features = [
    {
      icon: StethoscopeIcon,
      title: t`Patients & visits`,
      text: t`Records, alerts and visit history`,
    },
    {
      icon: DocumentTextIcon,
      title: t`Clinical notes`,
      text: t`Write notes and attach photos`,
    },
    {
      icon: CalendarIcon,
      title: t`Appointments & pharmacy`,
      text: t`Bookings, queue and stock`,
    },
  ]

  return (
    <main className="onboarding">
      <section className="onboarding-brand">
        <div className="onboarding-brand-head">
          <BrandMark className="onboarding-logo" />
          <div>
            <strong>VetCare</strong>
            <span>
              <Trans>Clinic workspace</Trans>
            </span>
          </div>
        </div>

        <div className="onboarding-intro">
          <h2>
            <Trans>Patient records, clinical notes and pharmacy in one place.</Trans>
          </h2>
          <p className="onboarding-lede">
            <Trans>
              A simple workspace for veterinary teams. Records stay on this computer and keep
              working offline.
            </Trans>
          </p>
          <ul className="onboarding-features">
            {features.map(({ icon: Icon, title, text }) => (
              <li key={title}>
                <span className="onboarding-feature-icon" aria-hidden>
                  <Icon size={18} />
                </span>
                <div className="onboarding-feature-copy">
                  <strong>{title}</strong>
                  <span>{text}</span>
                </div>
              </li>
            ))}
          </ul>
        </div>

        <p className="onboarding-brand-foot">
          <Trans>Built for veterinary teams</Trans>
        </p>
      </section>

      <section className="onboarding-auth">
        <div className="onboarding-auth-inner">
          <div className="onboarding-theme-row">
            <span>
              <Trans>Appearance</Trans>
            </span>
            <OnboardingTheme />
          </div>

          <div className="onboarding-heading">
            <h1>
              <Trans>Set up your clinic</Trans>
            </h1>
            <p>
              <Trans>Enter your clinic details to open VetCare. You can change them later in Settings.</Trans>
            </p>
          </div>

          <form
            className="onboarding-form"
            onSubmit={(event) => {
              event.preventDefault()
              start()
            }}
          >
            <Field label={t`Clinic name`} htmlFor="onboarding-name">
              <Input
                id="onboarding-name"
                className="onboarding-input"
                name="clinic-name"
                autoComplete="organization"
                value={name}
                autoFocus={prefersFinePointer()}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? 'onboarding-error' : undefined}
                onChange={(event) => setName(event.target.value)}
                placeholder={t`e.g. Baan Sathorn Animal Clinic`}
              />
            </Field>
            <Field label={t`Phone`} htmlFor="onboarding-phone">
              <Input
                id="onboarding-phone"
                className="onboarding-input"
                name="clinic-phone"
                type="tel"
                autoComplete="tel"
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
              />
            </Field>
            <Field label={t`Address`} htmlFor="onboarding-address">
              <Input
                id="onboarding-address"
                className="onboarding-input"
                name="clinic-address"
                autoComplete="street-address"
                value={address}
                onChange={(event) => setAddress(event.target.value)}
              />
            </Field>
            {error && (
              <p id="onboarding-error" className="onboarding-error" role="alert">
                {error}
              </p>
            )}
            <Button type="submit" className="onboarding-submit" data-testid="onboarding-start">
              <Trans>Open workspace</Trans>
            </Button>
          </form>

          <ul className="onboarding-notes">
            <li>
              <CheckCircleIcon size={15} aria-hidden />
              <span>
                <Trans>Works offline</Trans>
              </span>
            </li>
            <li>
              <CheckCircleIcon size={15} aria-hidden />
              <span>
                <Trans>Data stays on this computer</Trans>
              </span>
            </li>
            <li>
              <CheckCircleIcon size={15} aria-hidden />
              <span>
                <Trans>English & Thai</Trans>
              </span>
            </li>
          </ul>
        </div>
      </section>
    </main>
  )
}
