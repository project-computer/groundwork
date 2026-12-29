import { useEffect, useRef, useState } from 'react'
import { BedIcon } from '@solar-icons/react/linear/bed'
import { CalendarMarkIcon } from '@solar-icons/react/linear/calendar-mark'
import { CloseIcon } from '@solar-icons/react/linear/close'
import { HamburgerMenuIcon } from '@solar-icons/react/linear/hamburger-menu'
import { LayersIcon } from '@solar-icons/react/linear/layers'
import { TuningIcon } from '@solar-icons/react/linear/tuning'
import { UsersGroupRoundedIcon } from '@solar-icons/react/linear/users-group-rounded'
import { msg } from '@lingui/core/macro'
import type { MessageDescriptor } from '@lingui/core'
import { useLingui } from '@lingui/react/macro'
import { useApi } from '@/app/api/api-provider'
import { RoomsView } from '@/features/rooms'
import { BookingsView } from '@/features/bookings'
import { GuestsView } from '@/features/guests'
import { RoomTypesView } from '@/features/room-types'
import { SettingsView } from '@/features/settings'
import { initials } from '@/shared/lib/format'
import { LanguageToggle } from './language-toggle'
import { ThemeToggle } from './theme-toggle'

export type View = 'rooms' | 'bookings' | 'guests' | 'room-types' | 'settings'

interface NavEntry {
  id: View
  label: MessageDescriptor
  icon: typeof BedIcon
}

const nav: readonly NavEntry[] = [
  { id: 'rooms', label: msg`Rooms`, icon: BedIcon },
  { id: 'bookings', label: msg`Bookings`, icon: CalendarMarkIcon },
  { id: 'guests', label: msg`Guests`, icon: UsersGroupRoundedIcon },
  { id: 'room-types', label: msg`Room types`, icon: LayersIcon },
  { id: 'settings', label: msg`Settings`, icon: TuningIcon },
]

/** The back-office shell: sidebar navigation, topbar and the active view. */
export const HotelApp = () => {
  const api = useApi()
  const { t, i18n } = useLingui()
  const [view, setView] = useState<View>('rooms')
  const [hotelName, setHotelName] = useState('')
  const [mobileNav, setMobileNav] = useState(false)
  const menuButtonRef = useRef<HTMLButtonElement>(null)
  const closeButtonRef = useRef<HTMLButtonElement>(null)

  // The hotel name is chrome: it labels the sidebar and breadcrumb, so load it
  // once and update it when Settings saves a new name.
  useEffect(() => {
    let active = true
    api.getSettings().then(
      (settings) => {
        if (active) setHotelName(settings.name)
      },
      () => {
        // The Settings view surfaces connection problems; the chrome falls back to "Hotel".
      },
    )
    return () => {
      active = false
    }
  }, [api])

  const closeMobileNav = () => {
    setMobileNav(false)
    menuButtonRef.current?.focus()
  }

  // The mobile drawer is a temporary surface: Escape closes it, focus moves
  // into it on open, Tab wraps inside it, and focus returns to the menu button.
  useEffect(() => {
    if (!mobileNav) return
    closeButtonRef.current?.focus()
    const sidebar = document.getElementById('hotel-sidebar')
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
        last?.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first?.focus()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [mobileNav])

  const entry = nav.find((item) => item.id === view)

  useEffect(() => {
    const page = entry ? i18n._(entry.label) : 'Hotel'
    document.title = hotelName ? `${page} — ${hotelName}` : `${page} — Hotel back office`
  }, [entry, i18n, hotelName])

  const selectView = (next: View) => {
    setView(next)
    if (mobileNav) setMobileNav(false)
    // The view is now the context: focus the workspace so keyboard and
    // screen-reader users land in it, not on the button that opened it.
    requestAnimationFrame(() => document.getElementById('main-content')?.focus())
  }

  const displayName = hotelName || t`Hotel`

  return (
    <div className="app-shell">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-card focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:text-foreground focus:shadow"
      >
        {t`Skip to content`}
      </a>
      <aside id="hotel-sidebar" className={`sidebar ${mobileNav ? 'sidebar-open' : ''}`}>
        <div className="brand">
          <div className="brand-mark" aria-hidden>
            <BedIcon size={19} />
          </div>
          <div>
            <strong>{displayName}</strong>
            <span>{t`Back office`}</span>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            className="icon-button mobile-close"
            onClick={closeMobileNav}
            aria-label={t`Close menu`}
          >
            <CloseIcon size={18} aria-hidden />
          </button>
        </div>
        <nav className="main-nav" aria-label={t`Main navigation`}>
          {nav.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => selectView(id)}
              aria-current={view === id ? 'page' : undefined}
              className={`nav-item${view === id ? ' active' : ''}`}
            >
              <Icon size={18} aria-hidden />
              <span>{i18n._(label)}</span>
            </button>
          ))}
        </nav>
        <div className="sidebar-foot">
          <div className="profile">
            <div className="avatar" aria-hidden>
              {initials(displayName)}
            </div>
            <div>
              <strong>{displayName}</strong>
              <span>{t`Rooms · guests · bookings`}</span>
            </div>
          </div>
        </div>
      </aside>
      {mobileNav && (
        <button
          type="button"
          className="sidebar-backdrop"
          onClick={closeMobileNav}
          aria-label={t`Close navigation`}
        />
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
            aria-controls="hotel-sidebar"
          >
            <HamburgerMenuIcon size={20} aria-hidden />
          </button>
          <div className="breadcrumbs">
            <span>{displayName}</span>
            <span aria-hidden>/</span>
            <strong>{i18n._(entry?.label ?? msg`Rooms`)}</strong>
          </div>
          <div className="top-actions">
            <LanguageToggle />
            <ThemeToggle />
          </div>
        </header>
        <div className="page-wrap">
          {view === 'rooms' && <RoomsView />}
          {view === 'bookings' && <BookingsView />}
          {view === 'guests' && <GuestsView />}
          {view === 'room-types' && <RoomTypesView />}
          {view === 'settings' && <SettingsView onHotelNameChange={setHotelName} />}
        </div>
      </main>
    </div>
  )
}
