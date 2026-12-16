import { fireEvent, render, waitFor } from '@testing-library/react-native'
import { createEmptyClinicState, createEmptyPharmacyState, type ClinicState, type PharmacyState } from '@groundwork/clinic-core'
import SettingsScreen from '../(tabs)/settings'
import { createMemoryPersistence, createMemoryTokenStore, memoryReducerPorts } from '../../src/platform/memory'
import { MobileStoreProvider, type MobileStoreDeps } from '../../src/store/mobile-store'
import { PharmacyStoreProvider, type PharmacyStoreDeps } from '../../src/store/pharmacy-store'

const mockPush = jest.fn()

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush }),
}))

const PHARMACY_CONFIG_KEY = 'vetcare:mobile:pharmacy:sync:config:v1'
const PHARMACY_TOKEN_KEY = 'vetcare:mobile:pharmacy:sync:token:v1'
const PHARMACY_META_KEY = 'vetcare:mobile:pharmacy:sync:meta:v1'

const namedClinic = (): ClinicState => ({
  ...createEmptyClinicState(() => 'clinic-1'),
  clinic: { id: 'clinic-1', name: 'Baan Sathorn Animal Clinic', timezone: 'Asia/Bangkok', currency: 'THB', setupComplete: true },
})

const pharmacyDocument = (): PharmacyState => ({
  ...createEmptyPharmacyState(),
  pharmacy: { id: 'pharmacy-1', name: 'Baan Sathorn Pharmacy', timezone: 'Asia/Bangkok', currency: 'THB', setupComplete: true },
})

/** Both providers over the one shared token store (the device
 * composition's single SecureStore), clinic unenrolled in both cases. */
const renderSettings = async (pharmacyEnrolled: boolean) => {
  const tokenStore = createMemoryTokenStore()
  if (pharmacyEnrolled) {
    await tokenStore.setToken(PHARMACY_CONFIG_KEY, JSON.stringify({ url: 'https://sync.example.test', deviceName: 'Phone' }))
    await tokenStore.setToken(PHARMACY_TOKEN_KEY, 'pharmacy-device-token')
    await tokenStore.setToken(PHARMACY_META_KEY, JSON.stringify({ deviceId: 'pharmacy-device-1', serverVersion: 1, dirty: false }))
  }
  const clinicDeps: MobileStoreDeps = {
    persistence: createMemoryPersistence<ClinicState>(namedClinic()),
    transport: {
      pullDocument: async () => ({ ok: false, reason: 'network' }),
      pushDocument: async () => ({ ok: false, reason: 'network' }),
    },
    tokenStore,
    reducerPorts: memoryReducerPorts,
    reachability: { isOnline: () => true },
  }
  const pharmacyDeps: PharmacyStoreDeps = {
    persistence: createMemoryPersistence<PharmacyState>(pharmacyDocument()),
    transport: {
      pullDocument: async () => ({ version: 1, document: null, updatedAt: null, clinicId: 'pharmacy-1' }),
      pushDocument: async () => ({ ok: true, version: 1, duplicate: false }),
    },
    tokenStore,
    reducerPorts: memoryReducerPorts,
    reachability: { isOnline: () => true },
  }
  const screen = await render(
    <MobileStoreProvider deps={clinicDeps}>
      <PharmacyStoreProvider deps={pharmacyDeps}>
        <SettingsScreen />
      </PharmacyStoreProvider>
    </MobileStoreProvider>,
  )
  return screen
}

describe('mobile settings lists both sync states (#89)', () => {
  beforeEach(() => {
    mockPush.mockClear()
  })

  it('shows the clinic off and the pharmacy synced as separate rows', async () => {
    const screen = await renderSettings(true)
    await waitFor(() => expect(screen.getByText('Synced')).toBeTruthy())
    expect(screen.getByText('Clinic sync')).toBeTruthy()
    expect(screen.getByText('Sync is off')).toBeTruthy()
    expect(screen.getByText('Pharmacy sync')).toBeTruthy()
    expect(screen.queryByTestId('settings-setup-pharmacy-sync')).toBeNull()
  })

  it('shows the pharmacy not set up with its own setup action', async () => {
    const screen = await renderSettings(false)
    await waitFor(() => expect(screen.getByText('Not set up yet')).toBeTruthy())
    await fireEvent.press(screen.getByTestId('settings-setup-pharmacy-sync'))
    expect(mockPush).toHaveBeenCalledWith('/enroll-pharmacy')
  })
})
