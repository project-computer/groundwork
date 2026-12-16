import { fireEvent, render, waitFor } from '@testing-library/react-native'
import { createEmptyClinicState, newVisit, type ClinicState } from '@groundwork/clinic-core'
import VisitScreen from '../[id]/visits/[visitId]'
import { SaveStatus } from '../../../../src/components/save-status'
import { createMemoryPersistence, createMemoryTokenStore, memoryReducerPorts } from '../../../../src/platform/memory'
import { MobileStoreProvider, useMobileStore, type MobileStoreDeps } from '../../../../src/store/mobile-store'

let mockParams: { id?: string; visitId?: string } = {}

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => mockParams,
  useRouter: () => ({ back: jest.fn(), push: jest.fn() }),
}))

const fixtureState = (): ClinicState => ({
  ...createEmptyClinicState(() => 'clinic-1'),
  clinic: { id: 'clinic-1', name: 'Baan Sathorn Animal Clinic', timezone: 'Asia/Bangkok', currency: 'THB', setupComplete: true },
  owners: [{ id: 'o1', name: 'Ann Lee', phone: '081-234-5678', version: 1 }],
  patients: [
    { id: 'p1', ownerId: 'o1', mrn: 'PT-2026-0001', name: 'Milo', species: 'Dog', breed: 'Golden Retriever', sex: 'Male', birthDate: '2024-01-01', allergies: [], medicalAlerts: [], version: 1 },
  ],
  appointments: [
    { id: 'a1', patientId: 'p1', startsAt: '2026-02-01T09:00:00Z', durationMin: 30, reason: 'Itchy ears', vetName: 'Dr. Nu', status: 'in_consult', version: 1 },
  ],
  visits: [
    {
      ...newVisit('v1', 'p1', '2026-02-01T09:00:00Z'),
      appointmentId: 'a1',
      pe: { weightKg: '4.2', tempC: '', heartRate: '', respRate: '', notes: '' },
      assessment: { notes: '', diagnoses: [{ id: 'd1', description: 'Otitis externa', status: 'confirmed' }] },
    },
  ],
})

/** Mirrors the app-level indicator in app/_layout.tsx (W1), which is the
 * always-visible save status above every screen, encounter included. */
const SaveProbe = () => {
  const { store, retrySave } = useMobileStore()
  return <SaveStatus status={store.session.saveStatus} saveError={store.session.saveError} onRetry={retrySave} />
}

const renderEncounter = async (persistence: ReturnType<typeof createMemoryPersistence<ClinicState>>) => {
  const deps: MobileStoreDeps = {
    persistence,
    transport: {
      pullDocument: async () => ({ ok: false, reason: 'network' }),
      pushDocument: async () => ({ ok: false, reason: 'network' }),
    },
    tokenStore: createMemoryTokenStore(),
    reducerPorts: memoryReducerPorts,
    reachability: { isOnline: () => false },
  }
  const screen = await render(
    <MobileStoreProvider deps={deps}>
      <SaveProbe />
      <VisitScreen />
    </MobileStoreProvider>,
  )
  await waitFor(() => expect(screen.getByTestId('encounter-cc')).toBeTruthy())
  return screen
}

describe('mobile encounter (#82)', () => {
  beforeEach(() => {
    mockParams = { id: 'p1', visitId: 'v1' }
  })

  it('editing CC/Hx/Plan updates the Visit in the store, autosaves offline, and survives a relaunch', async () => {
    const persistence = createMemoryPersistence<ClinicState>(fixtureState())
    const screen = await renderEncounter(persistence)
    expect(screen.getByTestId('visit-patient-name').props.children).toBe('Milo')
    expect(screen.queryByTestId('visit-section-started-cc')).toBeNull()
    // PE/Assessment stay read-only text in the editor (W9 owns their editors).
    expect(screen.getByText(/Otitis externa/)).toBeTruthy()
    expect(screen.queryByTestId('encounter-pe')).toBeNull()

    await fireEvent.changeText(screen.getByTestId('encounter-cc'), 'Sneezing')
    await fireEvent.changeText(screen.getByTestId('encounter-hx'), 'Since yesterday')
    await fireEvent.changeText(screen.getByTestId('encounter-plan'), 'Recheck in 3 days')
    await fireEvent.changeText(screen.getByTestId('encounter-follow-up-date'), '2027-01-20')

    await waitFor(() => expect(screen.getByText('Saving…')).toBeTruthy())
    expect(screen.getByTestId('visit-section-started-cc')).toBeTruthy()
    expect(screen.getByTestId('visit-section-started-plan')).toBeTruthy()

    await waitFor(() => expect(screen.getByText('Saved')).toBeTruthy(), { timeout: 3000 })
    const saved = persistence.snapshot()?.visits.find((visit) => visit.id === 'v1')
    expect(saved?.cc).toBe('Sneezing')
    expect(saved?.hx).toBe('Since yesterday')
    expect(saved?.plan).toEqual({ text: 'Recheck in 3 days', followUpDate: '2027-01-20' })

    // Kill + relaunch over the same local store: typed text is still there.
    await screen.unmount()
    const relaunched = await renderEncounter(persistence)
    expect(relaunched.getByTestId('encounter-cc').props.value).toBe('Sneezing')
    expect(relaunched.getByTestId('encounter-hx').props.value).toBe('Since yesterday')
    expect(relaunched.getByTestId('encounter-plan').props.value).toBe('Recheck in 3 days')
    expect(relaunched.getByTestId('encounter-follow-up-date').props.value).toBe('2027-01-20')
  })

  it('an invalid follow-up date shows the hint and never reaches the stored Visit', async () => {
    const persistence = createMemoryPersistence<ClinicState>(fixtureState())
    const screen = await renderEncounter(persistence)
    await fireEvent.changeText(screen.getByTestId('encounter-follow-up-date'), '20/01/2027')
    expect(screen.getByTestId('encounter-follow-up-error')).toBeTruthy()
    expect(screen.getByText('Give the follow-up date as YYYY-MM-DD.')).toBeTruthy()
    expect(persistence.snapshot()?.visits.find((visit) => visit.id === 'v1')?.plan.followUpDate).toBeUndefined()
  })

  it('discarding removes the Visit and returns its Appointment to the waiting queue', async () => {
    const persistence = createMemoryPersistence<ClinicState>(fixtureState())
    const screen = await renderEncounter(persistence)
    await fireEvent.press(screen.getByTestId('visit-discard'))
    await fireEvent.press(screen.getByTestId('visit-discard-confirm'))
    await waitFor(() => expect(persistence.snapshot()?.visits).toHaveLength(0))
    expect(persistence.snapshot()?.appointments[0]?.status).toBe('checked_in')
  })
})
