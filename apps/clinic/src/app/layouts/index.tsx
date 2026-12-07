import { useEffect, useRef, useState } from 'react'
import { CalendarMarkIcon } from '@solar-icons/react/linear/calendar-mark'
import { CloseIcon } from '@solar-icons/react/linear/close'
import { HamburgerMenuIcon } from '@solar-icons/react/linear/hamburger-menu'
import { PawPrintIcon } from '@solar-icons/react/linear/paw-print'
import { StethoscopeIcon } from '@solar-icons/react/linear/stethoscope'
import { TuningIcon } from '@solar-icons/react/linear/tuning'
import { msg } from '@lingui/core/macro'
import type { MessageDescriptor } from '@lingui/core'
import { Trans, useLingui } from '@lingui/react/macro'
import { useClinic, type View } from '@/app/store/store'
import { initials } from '@/shared/lib/format'
import { ThemeToggle } from './theme-toggle'
import { LanguageToggle } from './language-toggle'
import { SaveStatus } from './save-status'
import { RejectionBanner } from './rejection-banner'
import { SaveErrorBanner } from '@/shared/ui/patterns/save-error-banner'
import { BootScreen } from './boot-screen'
import { Onboarding } from '@/features/onboarding'
import { PatientsView } from '@/features/patients'
import { VisitsView } from '@/features/visits'
import { ScheduleView } from '@/features/appointments'
import { SettingsView } from '@/features/settings'

interface NavEntry {
  id: View
  label: MessageDescriptor
  icon: typeof PawPrintIcon
}

/** Navigation stays shallow — the main task is completing a visit. */
const nav: readonly NavEntry[] = [
  { id: 'patients', label: msg`Patients`, icon: PawPrintIcon },
  { id: 'visits', label: msg`Visits`, icon: StethoscopeIcon },
  { id: 'appointments', label: msg`Appointments`, icon: CalendarMarkIcon },
  { id: 'settings', label: msg`Settings`, icon: TuningIcon },
]

type SetView = (view: View) => void

export const ClinicApp = () => {
  const { data, session, dispatch, hydrated } = useClinic()
  const { t, i18n } = useLingui()
  const [mobileNav, setMobileNav] = useState(false)
  const menuButtonRef = useRef<HTMLButtonElement>(null)
  const closeButtonRef = useRef<HTMLButtonElement>(null)

  // The mobile drawer is a temporary surface: Escape closes it, focus moves
  // into it on open and returns to the menu button on close.
  useEffect(() => {
    if (!mobileNav) return
    closeButtonRef.current?.focus()
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setMobileNav(false)
      menuButtonRef.current?.focus()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [mobileNav])

  // Never paint clinic data before the persisted document is restored.
  if (!hydrated) return <BootScreen />

  // A document that has not completed first run renders the identity form
  // instead of the workspace (issue 0006).
  if (data.clinic.setupComplete === false) return <Onboarding />

  const setView: SetView = (view) => {
    // Entering Visits starts from the picker rather than reopening whichever
    // encounter was last viewed; Patients starts from search.
    const patch: { view: View; visitId?: string; patientId?: string } = { view }
    if (view === 'visits') patch.visitId = undefined
    if (view === 'patients') patch.patientId = undefined
    dispatch({ type: 'session', patch })
    setMobileNav(false)
  }

  return (
    <div className="app-shell">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-card focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:text-foreground focus:shadow"
      >
        <Trans>Skip to content</Trans>
      </a>
      <aside id="clinic-sidebar" className={`sidebar ${mobileNav ? 'sidebar-open' : ''}`}>
        <div className="brand">
          <div className="brand-mark" aria-hidden>
            <PawPrintIcon size={19} />
          </div>
          <div>
            <strong>VetCare</strong>
            <span>
              <Trans>Clinic workspace</Trans>
            </span>
          </div>
          <button ref={closeButtonRef} type="button" className="icon-button mobile-close" onClick={() => setMobileNav(false)} aria-label={t`Close menu`}>
            <CloseIcon size={18} aria-hidden />
          </button>
        </div>
        <nav className="main-nav" aria-label={t`Main navigation`}>
          {nav.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setView(id)}
              aria-current={session.view === id ? 'page' : undefined}
              className={`nav-item${session.view === id ? ' active' : ''}`}
            >
              <Icon size={18} aria-hidden />
              <span>{i18n._(label)}</span>
            </button>
          ))}
        </nav>
        <div className="sidebar-foot">
          <div className="profile">
            <div className="avatar" aria-hidden>{initials(data.clinic.name)}</div>
            <div>
              <strong>{data.clinic.name}</strong>
              <span>
                <Trans>Local-first · your data stays here</Trans>
              </span>
            </div>
          </div>
        </div>
      </aside>
      {mobileNav && (
        <button type="button" className="sidebar-backdrop" onClick={() => setMobileNav(false)} aria-label={t`Close navigation`} />
      )}
      <main id="main-content" tabIndex={-1} className="main-content">
        <header className="topbar">
          <button
            ref={menuButtonRef}
            type="button"
            className="icon-button menu-button"
            onClick={() => setMobileNav(true)}
            aria-label={t`Open menu`}
            aria-expanded={mobileNav}
            aria-controls="clinic-sidebar"
          >
            <HamburgerMenuIcon size={20} aria-hidden />
          </button>
          <div className="breadcrumbs">
            <span>{data.clinic.name}</span>
            <span aria-hidden>/</span>
            <strong>{i18n._(nav.find((item) => item.id === session.view)?.label ?? msg`Patients`)}</strong>
          </div>
          <div className="top-actions">
            <SaveStatus />
            <LanguageToggle />
            <ThemeToggle />
          </div>
        </header>
        <SaveErrorBanner />
        <RejectionBanner />
        <div className="page-wrap">
          {session.view === 'patients' && <PatientsView />}
          {session.view === 'visits' && <VisitsView />}
          {session.view === 'appointments' && <ScheduleView />}
          {session.view === 'settings' && <SettingsView />}
        </div>
      </main>
    </div>
  )
}
