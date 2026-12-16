import { fireEvent, render, waitFor } from '@testing-library/react-native'
import { createEmptyPharmacyState, type PharmacyState } from '@groundwork/clinic-core'
import PharmacyScreen from '../pharmacy/index'
import { pharmacyFixture } from '../../../src/features/pharmacy/__tests__/fixture'
import { createMemoryPersistence, createMemoryTokenStore, memoryReducerPorts } from '../../../src/platform/memory'
import { PharmacyStoreProvider, type PharmacyStoreDeps } from '../../../src/store/pharmacy-store'

const mockPush = jest.fn()

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush }),
}))

const PHARMACY_CONFIG_KEY = 'vetcare:mobile:pharmacy:sync:config:v1'
const PHARMACY_TOKEN_KEY = 'vetcare:mobile:pharmacy:sync:token:v1'
const PHARMACY_META_KEY = 'vetcare:mobile:pharmacy:sync:meta:v1'

const pharmacyDocument = (): PharmacyState => ({
  ...createEmptyPharmacyState(),
  pharmacy: { id: 'pharmacy-1', name: 'Baan Sathorn Pharmacy', timezone: 'Asia/Bangkok', currency: 'THB', setupComplete: true },
})

const renderTab = async (enrolled: boolean, document: PharmacyState = pharmacyDocument()) => {
  const tokenStore = createMemoryTokenStore()
  if (enrolled) {
    await tokenStore.setToken(PHARMACY_CONFIG_KEY, JSON.stringify({ url: 'https://sync.example.test', deviceName: 'Phone' }))
    await tokenStore.setToken(PHARMACY_TOKEN_KEY, 'pharmacy-device-token')
    await tokenStore.setToken(PHARMACY_META_KEY, JSON.stringify({ deviceId: 'pharmacy-device-1', serverVersion: 1, dirty: false }))
  }
  const deps: PharmacyStoreDeps = {
    persistence: createMemoryPersistence<PharmacyState>(document),
    transport: {
      pullDocument: async () => ({ version: 1, document: null, updatedAt: null, clinicId: 'pharmacy-1' }),
      pushDocument: async () => ({ ok: true, version: 1, duplicate: false }),
    },
    tokenStore,
    reducerPorts: memoryReducerPorts,
    reachability: { isOnline: () => true },
  }
  const screen = await render(
    <PharmacyStoreProvider deps={deps}>
      <PharmacyScreen />
    </PharmacyStoreProvider>,
  )
  return screen
}

describe('mobile pharmacy tab sync status (#89)', () => {
  beforeEach(() => {
    mockPush.mockClear()
  })

  it('shows not set up and offers pharmacy enrollment when not enrolled', async () => {
    const screen = await renderTab(false)
    await waitFor(() => expect(screen.getByText('Not set up yet')).toBeTruthy())
    expect(screen.getByText('Pharmacy sync is not set up on this device yet. Enroll the pharmacy to share stock and sales with the pharmacy server.')).toBeTruthy()
    await fireEvent.press(screen.getByTestId('pharmacy-setup-sync'))
    expect(mockPush).toHaveBeenCalledWith('/enroll-pharmacy')
  })

  it('shows Synced once the pharmacy tenant is enrolled and current', async () => {
    const screen = await renderTab(true)
    await waitFor(() => expect(screen.getByText('Synced')).toBeTruthy())
    expect(screen.queryByTestId('pharmacy-setup-sync')).toBeNull()
    expect(screen.getByText('No products yet')).toBeTruthy()
  })

  it('opens the product detail route from a catalog row (#90)', async () => {
    const screen = await renderTab(true, pharmacyFixture())
    await waitFor(() => expect(screen.getByText('Amoxicillin 250')).toBeTruthy())
    await fireEvent.press(screen.getByTestId('product-row-p-amx'))
    expect(mockPush).toHaveBeenCalledWith('/(tabs)/pharmacy/p-amx')
  })
})
