import { useEffect, useRef, useState } from 'react'
import { CalendarMarkIcon } from '@solar-icons/react/linear/calendar-mark'
import { CloseIcon } from '@solar-icons/react/linear/close'
import { HamburgerMenuIcon } from '@solar-icons/react/linear/hamburger-menu'
import { PawPrintIcon } from '@solar-icons/react/linear/paw-print'
import { PillIcon } from '@solar-icons/react/linear/pill'
import { StethoscopeIcon } from '@solar-icons/react/linear/stethoscope'
import { TuningIcon } from '@solar-icons/react/linear/tuning'
import { msg } from '@lingui/core/macro'
import type { MessageDescriptor } from '@lingui/core'
import { Trans, useLingui } from '@lingui/react/macro'
import { useClinic, type View } from '@/app/store/store'
import { initials, todayKey } from '@/shared/lib/format'
import { apptDay } from '@/shared/lib/schedule'
import { ThemeToggle } from './theme-toggle'
import { LanguageToggle } from './language-toggle'
import { SaveStatus } from './save-status'
import { SyncStatus } from './sync-status'
import { SyncConflictBanner } from './sync-conflict-banner'
import { RejectionBanner } from './rejection-banner'
import { SaveErrorBanner } from '@/shared/ui/patterns/save-error-banner'
import { BootScreen } from './boot-screen'
import { Onboarding } from '@/features/onboarding'
import { PatientsView } from '@/features/patients'
import { VisitsView } from '@/features/visits'
import { ScheduleView } from '@/features/appointments'
import { PharmacyView } from '@/features/pharmacy'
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
  { id: 'pharmacy', label: msg`Pharmacy`, icon: PillIcon },
  { id: 'settings', label: msg`Settings`, icon: TuningIcon },
]

type SetView = (view: View) => void

export const ClinicApp = () => {
  const { data, session, dispatch, hydrated } = useClinic()
  const { t, i18n } = useLingui()
  const [mobileNav, setMobileNav] = useState(false)
  const menuButtonRef = useRef<HTMLButtonElement>(null)
  const closeButtonRef = useRef<HTMLButtonElement>(null)

  const closeMobileNav = () => {
    setMobileNav(false)
    menuButtonRef.current?.focus()
  }

  // Badge on the Appointments nav: how many of today's appointments still
  // need a hand (booked, waiting or in consult). Cancelled / done stay quiet.
  const openToday = data.appointments.filter(
    (appointment) =>
      apptDay(appointment.startsAt) === todayKey() &&
      (appointment.status === 'booked' || appointment.status === 'checked_in' || appointment.status === 'in_consult'),
  ).length

  // The mobile drawer is a temporary surface: Escape closes it, focus moves
  // into it on open, Tab wraps inside it, and focus returns to the menu
  // button on close.
  useEffect(() => {
    if (!mobileNav) return
    closeButtonRef.current?.focus()
    const sidebar = document.getElementById('clinic-sidebar')
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMobileNav(false)
        menuButtonRef.current?.focus()
        return
      }
      if (event.key !== 'Tab' || !sidebar) return
      const items = [...sidebar.querySelectorAll<HTMLElement>('a[href], button:not([disabled])')]
      if (items.length === 0) return
      const first = items[0]
      const last = items[items.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [mobileNav])

  // Keep the document title in step with the active view (2.4.2).
  const previousView = useRef(session.view)
  useEffect(() => {
    if (previousView.current === session.view) return
    previousView.current = session.view
    const entry = nav.find((item) => item.id === session.view)
    document.title = entry ? `${i18n._(entry.label)} — VetCare` : 'VetCare'
  }, [session.view, i18n])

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
    if (mobileNav) {
      setMobileNav(false)
    }
    // The view is now the context: focus the workspace so keyboard and
    // screen-reader users land in it, not on the button that opened it.
    requestAnimationFrame(() => document.getElementById('main-content')?.focus())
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
          <button ref={closeButtonRef} type="button" className="icon-button mobile-close" onClick={closeMobileNav} aria-label={t`Close menu`}>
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
              title={id === 'appointments' && openToday > 0 ? t`${openToday} open today` : undefined}
            >
              <Icon size={18} aria-hidden />
              <span>{i18n._(label)}</span>
              {id === 'appointments' && openToday > 0 && <em aria-hidden="true">{openToday}</em>}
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
        <button type="button" className="sidebar-backdrop" onClick={closeMobileNav} aria-label={t`Close navigation`} />
      )}
      <main id="main-content" tabIndex={-1} className="main-content" inert={mobileNav}>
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
            <SyncStatus />
            <LanguageToggle />
            <ThemeToggle />
          </div>
        </header>
        <SaveErrorBanner />
        <RejectionBanner />
        <SyncConflictBanner />
        <div className="page-wrap">
          {session.view === 'patients' && <PatientsView />}
          {session.view === 'visits' && <VisitsView />}
          {session.view === 'appointments' && <ScheduleView />}
          {session.view === 'pharmacy' && <PharmacyView />}
          {session.view === 'settings' && <SettingsView />}
        </div>
      </main>
    </div>
  )
}
