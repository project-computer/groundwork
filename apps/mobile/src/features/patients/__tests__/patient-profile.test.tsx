import { fireEvent, render, waitFor } from '@testing-library/react-native'
import { createEmptyClinicState, newVisit, type ClinicState, type Visit } from '@groundwork/clinic-core'
import { activateLocale } from '../../../lib/i18n'
import { createMemoryPersistence, createMemoryPhotoStore, createMemoryTokenStore, memoryFingerprintPort, memoryReducerPorts } from '../../../platform/memory'
import { MobileStoreProvider, type MobileStoreDeps, type PhotoSourcePort } from '../../../store/mobile-store'
import { PatientProfile } from '../patient-profile'

const inDays = (days: number): string => new Date(Date.now() + days * 86_400_000).toISOString()

const populatedVisit = (id: string, openedAt: string): Visit => ({
  ...newVisit(id, 'p1', openedAt),
  cc: 'Itchy ears',
  hx: 'Scratching since Monday',
  pe: { weightKg: '4.2', tempC: '38.5', heartRate: '120', respRate: '24', notes: 'Slight redness' },
  assessment: { notes: 'Both ears affected', diagnoses: [{ id: 'd1', description: 'Otitis externa', status: 'confirmed' }] },
  tx: { items: [{ id: 't1', description: 'Ear cleaning' }] },
  rx: { items: [{ id: 'r1', medication: 'Otifree', dose: '2 drops', route: 'both ears', frequency: 'twice daily', duration: '7 days' }] },
  plan: { text: 'Recheck in a week', followUpDate: '2027-01-15' },
})

const fixture = (): ClinicState => ({
  ...createEmptyClinicState(() => 'clinic-1'),
  owners: [{ id: 'o1', name: 'Ann Lee', phone: '081-234-5678', email: 'ann@example.com', address: '12 Silom Rd', version: 1 }],
  patients: [
    {
      id: 'p1',
      ownerId: 'o1',
      mrn: 'PT-2026-0001',
      name: 'Milo',
      species: 'Dog',
      breed: 'Golden Retriever',
      sex: 'Male',
      birthDate: '2024-01-01',
      weightKg: '4.2',
      microchip: '999000111222333',
      allergies: ['Chicken'],
      medicalAlerts: ['Airway watch'],
      version: 1,
    },
    { id: 'p2', ownerId: 'o1', mrn: 'PT-2026-0002', name: 'Luna', species: 'Cat', breed: '', sex: 'Female', birthDate: '2023-05-01', allergies: [], medicalAlerts: [], version: 1 },
  ],
  appointments: [
    { id: 'a-done', patientId: 'p1', startsAt: inDays(-1), durationMin: 30, reason: 'Checkup done', vetName: 'Dr Pim', status: 'completed', version: 1 },
    { id: 'a-cancelled', patientId: 'p1', startsAt: inDays(1), durationMin: 30, reason: 'Cancelled reason', vetName: 'Dr Pim', status: 'cancelled', version: 1 },
    { id: 'a-next', patientId: 'p1', startsAt: inDays(2), durationMin: 30, reason: 'Booster vaccination', vetName: 'Dr Pim', status: 'booked', version: 1 },
    { id: 'a-later', patientId: 'p1', startsAt: inDays(9), durationMin: 30, reason: 'Later appointment', vetName: 'Dr Pim', status: 'booked', version: 1 },
  ],
  visits: [
    { ...populatedVisit('v-old', '2026-01-05T09:00:00Z'), cc: 'Old complaint' },
    populatedVisit('v-new', '2026-02-01T09:00:00Z'),
    { ...newVisit('v-luna', 'p2', '2026-03-01T09:00:00Z'), cc: 'Luna complaint' },
  ],
})

describe('PatientProfile (read-only, R5)', () => {
  afterEach(() => {
    activateLocale('en')
  })

  it('renders every Overview section for a fixture Patient', async () => {
    const { getAllByText, getByText } = await render(<PatientProfile data={fixture()} patientId="p1" onOpenVisit={jest.fn()} />)
    expect(getByText('Milo')).toBeTruthy()
    expect(getAllByText(/PT-2026-0001/).length).toBeGreaterThan(0)
    expect(getAllByText(/Golden Retriever/).length).toBeGreaterThan(0)
    expect(getByText(/999000111222333/)).toBeTruthy()
    // Owner contact
    expect(getByText('Ann Lee')).toBeTruthy()
    expect(getByText(/081-234-5678/)).toBeTruthy()
    expect(getByText(/ann@example\.com/)).toBeTruthy()
    expect(getByText(/12 Silom Rd/)).toBeTruthy()
    // Allergies / alerts
    expect(getByText(/Chicken/)).toBeTruthy()
    expect(getByText(/Airway watch/)).toBeTruthy()
    // Next appointment is the earliest upcoming booked one, not past/cancelled/later
    expect(getByText('Next appointment')).toBeTruthy()
    expect(getByText(/Booster vaccination/)).toBeTruthy()
    expect(getByText(/Dr Pim/)).toBeTruthy()
    expect(getByText(/booked/)).toBeTruthy()
    // Recent visits
    expect(getByText('Recent visits')).toBeTruthy()
    expect(getByText('Itchy ears')).toBeTruthy()
  })

  it('renders edit/start/photo disabled with a coming-later hint', async () => {
    const { getByTestId, getByText } = await render(<PatientProfile data={fixture()} patientId="p1" />)
    for (const testID of ['profile-edit', 'profile-start-visit', 'profile-add-photo']) {
      expect(getByTestId(testID).props.accessibilityState).toMatchObject({ disabled: true })
    }
    expect(getByText('Coming in a later issue')).toBeTruthy()
    expect(getByTestId('patient-photo-placeholder')).toBeTruthy()
  })

  it('switches segments: history lists ordered visits without the Overview sections', async () => {
    const onOpenVisit = jest.fn()
    const { getByTestId, getByText, queryByText } = await render(<PatientProfile data={fixture()} patientId="p1" onOpenVisit={onOpenVisit} />)
    await fireEvent.press(getByText('Visit history'))
    expect(getByText('Itchy ears')).toBeTruthy()
    expect(getByText('Old complaint')).toBeTruthy()
    expect(queryByText('Luna complaint')).toBeNull()
    expect(queryByText('Patient details')).toBeNull()
    expect(queryByText('Ann Lee')).toBeNull()
    await fireEvent.press(getByTestId('visit-row-v-new'))
    expect(onOpenVisit).toHaveBeenCalledWith('v-new')
    await fireEvent.press(getByText('Overview'))
    expect(getByText('Patient details')).toBeTruthy()
    expect(getByText(/Booster vaccination/)).toBeTruthy()
  })

  it('opens a Visit from the Overview recent-visits row', async () => {
    const onOpenVisit = jest.fn()
    const { getByTestId } = await render(<PatientProfile data={fixture()} patientId="p1" onOpenVisit={onOpenVisit} />)
    await fireEvent.press(getByTestId('visit-row-v-new'))
    expect(onOpenVisit).toHaveBeenCalledWith('v-new')
  })

  it('shows empty states for allergies, alerts, next appointment and visits', async () => {
    const data: ClinicState = {
      ...fixture(),
      owners: [],
      appointments: [],
      visits: [],
      patients: [{ ...fixture().patients[0], ownerId: 'missing-owner', allergies: [], medicalAlerts: [] }],
    }
    const { getAllByText, getByText } = await render(<PatientProfile data={data} patientId="p1" />)
    expect(getAllByText(/None/).length).toBeGreaterThanOrEqual(2)
    expect(getByText('The owner record is missing.')).toBeTruthy()
    expect(getByText('No upcoming appointment')).toBeTruthy()
    expect(getByText('No visits yet')).toBeTruthy()
  })

  it('wires Add photo to the Photos gallery when the route enables it (issue #112)', async () => {
    const photoSource: PhotoSourcePort = {
      capturePhoto: async () => ({ status: 'cancelled' }),
      pickPhoto: async () => ({ status: 'cancelled' }),
    }
    const deps: MobileStoreDeps = {
      persistence: createMemoryPersistence<ClinicState>(fixture()),
      transport: {
        pullDocument: async () => ({ ok: false, reason: 'network' }),
        pushDocument: async () => ({ ok: false, reason: 'network' }),
      },
      tokenStore: createMemoryTokenStore(),
      reducerPorts: memoryReducerPorts,
      reachability: { isOnline: () => false },
      photoStore: createMemoryPhotoStore(),
      photoSource,
      fingerprint: memoryFingerprintPort,
    }
    const screen = await render(
      <MobileStoreProvider deps={deps}>
        <PatientProfile data={fixture()} patientId="p1" withPhotoGallery />
      </MobileStoreProvider>,
    )
    expect(screen.getByTestId('profile-add-photo').props.accessibilityState).not.toMatchObject({ disabled: true })
    await fireEvent.press(screen.getByTestId('profile-add-photo'))
    await waitFor(() => expect(screen.getByTestId('photo-device-label').props.children).toBe('On this device'))
    expect(screen.getByText('Photos')).toBeTruthy()
    expect(screen.queryByText('Patient details')).toBeNull()
  })

  it('shows the follow-up date on the Overview recent visit (#82)', async () => {
    const { getByTestId } = await render(<PatientProfile data={fixture()} patientId="p1" onOpenVisit={jest.fn()} />)
    expect(getByTestId('visit-follow-up-v-new').props.children.join('')).toContain('Follow-up: 15 Jan 2027')
  })

  it('enables Start visit and calls onStartVisit when wired (#82)', async () => {
    const onStartVisit = jest.fn()
    const { getByTestId } = await render(<PatientProfile data={fixture()} patientId="p1" onStartVisit={onStartVisit} />)
    expect(getByTestId('profile-start-visit').props.accessibilityState).not.toMatchObject({ disabled: true })
    await fireEvent.press(getByTestId('profile-start-visit'))
    expect(onStartVisit).toHaveBeenCalledTimes(1)
  })

  it('shows not-found for an unknown patient id', async () => {
    const { getByText } = await render(<PatientProfile data={fixture()} patientId="nope" />)
    expect(getByText('Patient not found')).toBeTruthy()
  })

  it('renders segment and section labels in Thai', async () => {
    activateLocale('th')
    const { getByText } = await render(<PatientProfile data={fixture()} patientId="p1" />)
    expect(getByText('ภาพรวม')).toBeTruthy()
    expect(getByText('ประวัติการรักษา')).toBeTruthy()
    expect(getByText('การรักษาล่าสุด')).toBeTruthy()
    expect(getByText('นัดหมายถัดไป')).toBeTruthy()
  })
})
