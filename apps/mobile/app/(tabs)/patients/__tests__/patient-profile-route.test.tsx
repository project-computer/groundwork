import { fireEvent, render, waitFor } from '@testing-library/react-native'
import { createEmptyClinicState, type ClinicState } from '@groundwork/clinic-core'
import appConfig from '../../../../app.json'
import PatientProfileScreen from '../[id]/index'
import VisitScreen from '../[id]/visits/[visitId]'
import { createMemoryPersistence, createMemoryPhotoStore, createMemoryTokenStore, memoryFingerprintPort, memoryReducerPorts } from '../../../../src/platform/memory'
import { MobileStoreProvider, type MobileStoreDeps, type PhotoSourcePort } from '../../../../src/store/mobile-store'

let mockParams: { id?: string; visitId?: string } = {}
const mockBack = jest.fn()
const mockPush = jest.fn()

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => mockParams,
  useRouter: () => ({ back: mockBack, push: mockPush }),
}))

const fixtureState = (): ClinicState => ({
  ...createEmptyClinicState(() => 'clinic-1'),
  clinic: { id: 'clinic-1', name: 'Baan Sathorn Animal Clinic', timezone: 'Asia/Bangkok', currency: 'THB', setupComplete: true },
  owners: [{ id: 'o1', name: 'Ann Lee', phone: '081-234-5678', version: 1 }],
  patients: [
    { id: 'p1', ownerId: 'o1', mrn: 'PT-2026-0001', name: 'Milo', species: 'Dog', breed: '', sex: 'Male', birthDate: '2024-01-01', allergies: [], medicalAlerts: [], version: 1 },
    { id: 'p2', ownerId: 'o1', mrn: 'PT-2026-0002', name: 'Luna', species: 'Cat', breed: '', sex: 'Female', birthDate: '2023-05-01', allergies: [], medicalAlerts: [], version: 1 },
  ],
  visits: [
    {
      id: 'v-new',
      patientId: 'p1',
      openedAt: '2026-02-01T09:00:00Z',
      cc: 'Itchy ears',
      hx: '',
      pe: { weightKg: '', tempC: '', heartRate: '', respRate: '', notes: '' },
      assessment: { notes: '', diagnoses: [] },
      tx: { items: [] },
      rx: { items: [] },
      plan: { text: '' },
      version: 1,
    },
  ],
})

const renderWithStore = async (screen: React.ReactElement, extra: Partial<MobileStoreDeps> = {}) => {
  const deps: MobileStoreDeps = {
    persistence: createMemoryPersistence<ClinicState>(fixtureState()),
    transport: {
      pullDocument: async () => ({ ok: false, reason: 'network' }),
      pushDocument: async () => ({ ok: false, reason: 'network' }),
    },
    tokenStore: createMemoryTokenStore(),
    reducerPorts: memoryReducerPorts,
    reachability: { isOnline: () => false },
    ...extra,
  }
  return render(<MobileStoreProvider deps={deps}>{screen}</MobileStoreProvider>)
}

describe('patient profile routes (R5 deep link)', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    mockParams = {}
  })

  it('opens the right profile from the vetcare://patients/<id> deep link', async () => {
    const deepLink = 'vetcare://patients/p1'
    expect(appConfig.expo.scheme).toBe('vetcare')
    // Expo Router maps vetcare://patients/<id> onto patients/[id] (the
    // (tabs) group is stripped from the path) and hands the screen the
    // id param; the route file itself is what makes that mapping real.
    mockParams = { id: deepLink.split('/').pop() }
    const { getAllByText, getByText, queryByText } = await renderWithStore(<PatientProfileScreen />)
    await waitFor(() => expect(getByText('Milo')).toBeTruthy())
    expect(getAllByText(/PT-2026-0001/).length).toBeGreaterThan(0)
    expect(queryByText('Luna')).toBeNull()
  })

  it('pushes the Visit route when a Visit row is pressed', async () => {
    mockParams = { id: 'p1' }
    const { getByTestId, getByText } = await renderWithStore(<PatientProfileScreen />)
    await waitFor(() => expect(getByText('Milo')).toBeTruthy())
    await fireEvent.press(getByTestId('visit-row-v-new'))
    expect(mockPush).toHaveBeenCalledWith('/(tabs)/patients/p1/visits/v-new')
  })

  it('wires the Photos gallery into the profile route when photo ports are composed (issue #112)', async () => {
    mockParams = { id: 'p1' }
    const photoSource: PhotoSourcePort = {
      capturePhoto: async () => ({ status: 'cancelled' }),
      pickPhoto: async () => ({ status: 'cancelled' }),
    }
    const { getByTestId, getByText } = await renderWithStore(<PatientProfileScreen />, {
      photoStore: createMemoryPhotoStore(),
      photoSource,
      fingerprint: memoryFingerprintPort,
    })
    await waitFor(() => expect(getByText('Milo')).toBeTruthy())
    await fireEvent.press(getByTestId('profile-add-photo'))
    await waitFor(() => expect(getByTestId('photo-pick')).toBeTruthy())
    expect(getByTestId('photo-device-label').props.children).toBe('On this device')
  })

  it('renders the encounter for its visitId param and goes back on demand', async () => {
    mockParams = { id: 'p1', visitId: 'v-new' }
    const { getByTestId, getByText } = await renderWithStore(<VisitScreen />)
    await waitFor(() => expect(getByTestId('encounter-cc').props.value).toBe('Itchy ears'))
    expect(getByText('CC — Chief complaint')).toBeTruthy()
    expect(getByTestId('visit-patient-name').props.children).toBe('Milo')
    await fireEvent.press(getByTestId('visit-back'))
    expect(mockBack).toHaveBeenCalledTimes(1)
  })

  it('Start visit on the profile creates a Visit and opens its encounter (#82)', async () => {
    mockParams = { id: 'p1' }
    const persistence = createMemoryPersistence<ClinicState>(fixtureState())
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
    const { getByTestId, getByText } = await render(
      <MobileStoreProvider deps={deps}>
        <PatientProfileScreen />
      </MobileStoreProvider>,
    )
    await waitFor(() => expect(getByText('Milo')).toBeTruthy())
    await fireEvent.press(getByTestId('profile-start-visit'))
    await waitFor(() => expect(mockPush).toHaveBeenCalled())
    const pushed = mockPush.mock.calls.at(-1)?.[0] as string
    expect(pushed).toMatch(/^\/\(tabs\)\/patients\/p1\/visits\/.+$/)
    const newVisitId = pushed.split('/').pop() as string
    await waitFor(() => expect(persistence.snapshot()?.visits.some((visit) => visit.id === newVisitId)).toBe(true), { timeout: 3000 })
    const created = persistence.snapshot()?.visits.find((visit) => visit.id === newVisitId)
    expect(created?.patientId).toBe('p1')
    expect(created?.cc).toBe('')
  })
})
