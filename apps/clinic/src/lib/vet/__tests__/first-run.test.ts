import { describe, expect, it } from 'vitest'
import { SESSION_TTL_MS } from '../auth'
import { createEmptyClinicState } from '../seed'
import { initialSession, reducer, type Store } from '../store'

/**
 * First-run setup (issue 0006) and the mandatory-PIN session rules (issue
 * 0005) at the reducer level: the document is the authoritative store, setup
 * runs once, the first PIN is a bootstrap for legacy documents, and every
 * sign-in starts a bounded 12-hour session.
 */

const credential = { pinHash: 'hash-2468', pinSalt: 'salt-2468' }

/** A legacy production document: set up before PINs existed, no member has one. */
const legacy = (): Store => {
  const data = createEmptyClinicState()
  return {
    data: {
      ...data,
      clinic: { ...data.clinic, id: 'clinic-legacy', name: 'Legacy Clinic', setupComplete: true },
      users: [{ id: 'u-old', name: 'Dr. Legacy', username: 'legacy', role: 'admin', active: true }],
    },
    session: { ...initialSession, currentUserId: 'u-old', locked: true },
  }
}

const unconfigured = (): Store => ({
  data: createEmptyClinicState(),
  session: { ...initialSession, currentUserId: '' },
})

describe('completeSetup (issue 0006)', () => {
  it('writes the clinic identity, the first admin and unlocks the session', () => {
    const next = reducer(unconfigured(), {
      type: 'completeSetup',
      clinic: { name: '  Baan Sathorn Animal Clinic  ', address: '', phone: '', email: '', currency: 'THB', timezone: 'Asia/Bangkok', vatRate: 0.07 },
      admin: { name: 'Dr. Mai', username: 'mai', credential },
    })
    expect(next.data.clinic).toMatchObject({ name: 'Baan Sathorn Animal Clinic', setupComplete: true })
    expect(next.data.users).toHaveLength(1)
    expect(next.data.users[0]).toMatchObject({ name: 'Dr. Mai', username: 'mai', role: 'admin', active: true, pinHash: 'hash-2468' })
    expect(next.session).toMatchObject({ currentUserId: next.data.users[0].id, locked: false, view: 'dashboard' })
    expect(next.data.audit[0]).toMatchObject({ action: 'clinic.setup' })
  })

  it('runs exactly once — a second setup is refused', () => {
    const first = reducer(unconfigured(), {
      type: 'completeSetup',
      clinic: { name: 'Clinic', address: '', phone: '', email: '', currency: 'THB', timezone: 'Asia/Bangkok', vatRate: 0.07 },
      admin: { name: 'Dr. Mai', username: 'mai', credential },
    })
    const second = reducer(first, {
      type: 'completeSetup',
      clinic: { name: 'Other', address: '', phone: '', email: '', currency: 'USD', timezone: 'Asia/Bangkok', vatRate: 0.07 },
      admin: { name: 'Dr. No', username: 'no', credential },
    })
    expect(second.data.clinic.name).toBe('Clinic')
    expect(second.session.lastRejection).toMatchObject({ code: 'clinic.already_initialized' })
  })

  it('refuses an incomplete profile', () => {
    const next = reducer(unconfigured(), {
      type: 'completeSetup',
      clinic: { name: '   ', address: '', phone: '', email: '', currency: 'THB', timezone: 'Asia/Bangkok', vatRate: 0.07 },
      admin: { name: 'Dr. Mai', username: 'mai', credential },
    })
    expect(next.data.users).toHaveLength(0)
    expect(next.data.clinic.setupComplete).toBe(false)
    expect(next.session.lastRejection).toMatchObject({ code: 'setup.incomplete' })
  })
})

describe('bootstrapPin (issue 0005)', () => {
  it('sets the first PIN and signs the member in', () => {
    const next = reducer(legacy(), { type: 'bootstrapPin', id: 'u-old', credential })
    expect(next.data.users[0]).toMatchObject({ pinHash: 'hash-2468', pinSalt: 'salt-2468' })
    expect(next.session).toMatchObject({ currentUserId: 'u-old', locked: false })
    expect(next.data.audit[0]).toMatchObject({ action: 'staff.pin_set' })
  })

  it('is refused once any active member holds a PIN', () => {
    const secured = reducer(legacy(), { type: 'bootstrapPin', id: 'u-old', credential })
    const again = reducer(secured, { type: 'bootstrapPin', id: 'u-old', credential: { pinHash: 'h2', pinSalt: 's2' } })
    expect(again.data.users[0].pinHash).toBe('hash-2468')
    expect(again.session.lastRejection).toMatchObject({ code: 'auth.already_secured' })
  })
})

describe('session TTL (issue 0005)', () => {
  it('starts a fresh 12-hour window on every sign-in', () => {
    const data = createEmptyClinicState()
    const store: Store = {
      data: { ...data, users: [{ id: 'u-1', name: 'Dr. Pim', username: 'pim', role: 'veterinarian', active: true, ...credential }] },
      session: { ...initialSession, currentUserId: 'u-1', locked: true },
    }
    const before = Date.now()
    const next = reducer(store, { type: 'signIn', userId: 'u-1' })
    expect(next.session.locked).toBe(false)
    const expiresAt = Date.parse(next.session.expiresAt!)
    expect(expiresAt).toBeGreaterThanOrEqual(before + SESSION_TTL_MS)
    expect(expiresAt).toBeLessThanOrEqual(Date.now() + SESSION_TTL_MS)
  })

  it('signOut locks the session and clears the window', () => {
    const data = createEmptyClinicState()
    const store: Store = {
      data: { ...data, users: [{ id: 'u-1', name: 'Dr. Pim', username: 'pim', role: 'veterinarian', active: true, ...credential }] },
      session: { ...initialSession, currentUserId: 'u-1', expiresAt: new Date(Date.now() + SESSION_TTL_MS).toISOString() },
    }
    const next = reducer(store, { type: 'signOut' })
    expect(next.session.locked).toBe(true)
    expect(next.session.expiresAt).toBeUndefined()
  })

  it('refuses sign-in for a deactivated member', () => {
    const data = createEmptyClinicState()
    const store: Store = {
      data: { ...data, users: [{ id: 'u-1', name: 'Dr. Pim', username: 'pim', role: 'veterinarian', active: false, ...credential }] },
      session: { ...initialSession, currentUserId: 'u-1', locked: true },
    }
    const next = reducer(store, { type: 'signIn', userId: 'u-1' })
    expect(next.session.locked).toBe(true)
    expect(next.session.lastRejection).toMatchObject({ code: 'auth.inactive_member' })
  })
})
