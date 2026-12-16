import { act, fireEvent, render, waitFor } from '@testing-library/react-native'
import { Pressable, Text } from 'react-native'
import {
  createEmptyPharmacyState,
  type PharmacyState,
  type PullFailure,
  type PullResult,
  type PushResult,
  type SyncConfig,
  type SyncMeta,
} from '@groundwork/clinic-core'
import { createMemoryPersistence, createMemoryTokenStore, memoryReducerPorts } from '../../platform/memory'
import {
  PharmacyStoreProvider,
  pharmacySyncAdapter,
  usePharmacyStore,
  type PharmacyStoreDeps,
} from '../pharmacy-store'
import type { RegisterDevicePort } from '../mobile-store'

/**
 * #89: the pharmacy document pulls/pushes independently of the clinic
 * document — its own enrollment (own device id, own SecureStore keys),
 * the shared engine over the envelope adapter, conflict resolution, and
 * the sync-authority state the P6 gate reads. Real reducer + in-memory
 * adapters + a fake transport at the network edge (clinic conflict-test
 * pattern).
 */

const CONFIG_KEY = 'vetcare:mobile:pharmacy:sync:config:v1'
const TOKEN_KEY = 'vetcare:mobile:pharmacy:sync:token:v1'
const META_KEY = 'vetcare:mobile:pharmacy:sync:meta:v1'
const CLINIC_TOKEN_KEY = 'vetcare:mobile:sync:token:v1'
const SERVER_URL = 'https://sync.example.test'
const ADMIN_TOKEN = 'admin-secret-never-stored'

interface Envelope {
  clinic: { id: string; name: string; timezone: string; currency: string; setupComplete: boolean }
  pharmacy: PharmacyState
}

interface FakeServer {
  transport: PharmacyStoreDeps['transport']
  document: () => PharmacyState
  envelope: () => Envelope
  version: () => number
  /** Another pharmacy device publishes while this phone is away. */
  publish: (document: PharmacyState) => void
  pushCalls: () => number
}

const createFakeServer = (initial: PharmacyState, initialVersion = 1): FakeServer => {
  let version = initialVersion
  let stored: Envelope = pharmacySyncAdapter.describe(initial).payload as Envelope
  let pushes = 0
  const clinicIdOf = (payload: Envelope): string => payload.clinic.id
  return {
    transport: {
      pullDocument: async (_config: SyncConfig, clinicId: string | null, since: number): Promise<PullResult | PullFailure> => {
        if (since >= version) return { version, document: null, updatedAt: null, clinicId: clinicIdOf(stored) }
        return { version, document: stored, updatedAt: null, clinicId: clinicId ?? clinicIdOf(stored) }
      },
      pushDocument: async (_config: SyncConfig, meta: SyncMeta, _requestId: string, document: unknown): Promise<PushResult> => {
        pushes += 1
        if (meta.serverVersion !== version) return { ok: false, reason: 'conflict', version }
        stored = document as Envelope
        version += 1
        return { ok: true, version, duplicate: false }
      },
    },
    document: () => stored.pharmacy,
    envelope: () => stored,
    version: () => version,
    publish: (document) => {
      stored = pharmacySyncAdapter.describe(document).payload as Envelope
      version += 1
    },
    pushCalls: () => pushes,
  }
}

const product = (sku: string, name: string) => ({
  name,
  sku,
  category: 'medicine' as const,
  type: 'medicine' as const,
  regulatory: 'veterinary_medicine' as const,
  unit: 'bottle',
  purchasePriceMinor: 1000,
  sellingPriceMinor: 1500,
  trackBatches: false,
  trackExpiry: false,
  minimumStock: 0,
})

const basePharmacy = (name: string): PharmacyState => ({
  ...createEmptyPharmacyState(),
  pharmacy: { id: 'pharmacy-1', name, timezone: 'Asia/Bangkok', currency: 'THB', setupComplete: true },
  products: [{ id: 'product-seed', ...product('AMX-250', 'Amoxicillin 250'), version: 1 }],
  audit: [],
})

let enrollTarget: { url: string; adminToken: string; deviceName: string } | null = null
let addProductTarget: { sku: string; name: string } | null = null

const Probe = () => {
  const value = usePharmacyStore()
  const conflict = value.store.session.syncConflict
  return (
    <>
      <Text testID="probe-status">{value.store.session.syncStatus}</Text>
      <Text testID="probe-enrolled">{String(value.enrolled)}</Text>
      <Text testID="probe-authority">{String(value.hasSyncAuthority)}</Text>
      <Text testID="probe-pharmacy-id">{value.store.data.pharmacy.id}</Text>
      <Text testID="probe-pharmacy-name">{value.store.data.pharmacy.name}</Text>
      <Text testID="probe-products">{value.store.data.products.map((row) => row.sku).join(',')}</Text>
      <Text testID="probe-server-version">{value.store.session.serverVersion ?? ''}</Text>
      <Text testID="probe-conflict-version">{conflict ? String(conflict.version) : ''}</Text>
      <Pressable
        testID="probe-enroll"
        onPress={() => {
          if (enrollTarget) void value.enroll(enrollTarget)
        }}
      />
      <Pressable
        testID="probe-add-product"
        onPress={() => {
          if (addProductTarget) value.dispatch({ type: 'productCreate', product: product(addProductTarget.sku, addProductTarget.name) })
        }}
      />
      <Pressable testID="probe-sync" onPress={() => void value.syncNow()} />
      <Pressable testID="probe-resolve-local" onPress={() => void value.resolveSync('local')} />
    </>
  )
}

const seedEnrolled = async (tokenStore: ReturnType<typeof createMemoryTokenStore>, serverVersion: number): Promise<void> => {
  await tokenStore.setToken(CONFIG_KEY, JSON.stringify({ url: SERVER_URL, deviceName: 'Phone' }))
  await tokenStore.setToken(TOKEN_KEY, 'pharmacy-device-token')
  await tokenStore.setToken(META_KEY, JSON.stringify({ deviceId: 'pharmacy-device-1', serverVersion, dirty: false }))
}

interface Setup {
  screen: Awaited<ReturnType<typeof render>>
  server: FakeServer
  tokenStore: ReturnType<typeof createMemoryTokenStore>
  persistence: ReturnType<typeof createMemoryPersistence<PharmacyState>>
  registerDevice: jest.Mock
}

const setup = async (options: {
  local: PharmacyState
  server: FakeServer
  enrolledServerVersion?: number
  transport?: PharmacyStoreDeps['transport']
}): Promise<Setup> => {
  const tokenStore = createMemoryTokenStore()
  if (options.enrolledServerVersion !== undefined) await seedEnrolled(tokenStore, options.enrolledServerVersion)
  const persistence = createMemoryPersistence<PharmacyState>(options.local)
  const registerDevice = jest.fn<ReturnType<RegisterDevicePort>, Parameters<RegisterDevicePort>>(async () => ({
    ok: true,
    token: 'pharmacy-device-token',
    deviceId: 'pharmacy-device-1',
  }))
  const deps: PharmacyStoreDeps = {
    persistence,
    transport: options.transport ?? options.server.transport,
    tokenStore,
    reducerPorts: { clock: { now: () => new Date('2026-01-02T03:04:05.000Z') }, id: memoryReducerPorts.id },
    reachability: { isOnline: () => true },
    registerDevice,
  }
  const screen = await render(
    <PharmacyStoreProvider deps={deps}>
      <Probe />
    </PharmacyStoreProvider>,
  )
  await waitFor(() => expect(screen.getByTestId('probe-enrolled').props.children).toBe(String(options.enrolledServerVersion !== undefined)))
  return { screen, server: options.server, tokenStore, persistence, registerDevice }
}

const text = (screen: Setup['screen'], testID: string): string => String(screen.getByTestId(testID).props.children)

describe('mobile pharmacy store (#89)', () => {
  it('pulls the server pharmacy document on open without touching clinic keys', async () => {
    const serverDoc = basePharmacy('Server Pharmacy')
    const server = createFakeServer(serverDoc, 2)
    const local = { ...basePharmacy('Old Local Name'), products: [] }
    const { screen, persistence, tokenStore } = await setup({ local, server, enrolledServerVersion: 1 })

    await waitFor(() => expect(text(screen, 'probe-status')).toBe('synced'))
    expect(text(screen, 'probe-pharmacy-name')).toBe('Server Pharmacy')
    expect(text(screen, 'probe-products')).toBe('AMX-250')
    expect(text(screen, 'probe-authority')).toBe('true')
    // The pulled document persists to the pharmacy table port only.
    await waitFor(() => expect(persistence.snapshot()?.pharmacy.name).toBe('Server Pharmacy'))
    expect(tokenStore.snapshot()[CLINIC_TOKEN_KEY]).toBeUndefined()
  })

  it('enrolls as its own device/tenant with pharmacy-only SecureStore keys', async () => {
    const serverDoc = basePharmacy('Server Pharmacy')
    const server = createFakeServer(serverDoc, 1)
    const local = { ...createEmptyPharmacyState(), pharmacy: { id: 'pharmacy-local', name: '', timezone: 'Asia/Bangkok', currency: 'THB', setupComplete: false } }
    const { screen, tokenStore, registerDevice } = await setup({ local, server })
    expect(text(screen, 'probe-authority')).toBe('true')

    const localPharmacyId = text(screen, 'probe-pharmacy-id')
    enrollTarget = { url: SERVER_URL, adminToken: ADMIN_TOKEN, deviceName: 'Shop Phone' }
    await act(async () => {
      await fireEvent.press(screen.getByTestId('probe-enroll'))
    })

    await waitFor(() => expect(text(screen, 'probe-status')).toBe('synced'))
    // Registered under the pharmacy tenant id with its own device id.
    expect(registerDevice).toHaveBeenCalledTimes(1)
    const [, clinicIdArg, deviceIdArg] = registerDevice.mock.calls[0]
    expect(clinicIdArg).toBe(localPharmacyId)
    expect(deviceIdArg).toBeTruthy()
    // Empty local pharmacy joins the server copy (engine discovery pull).
    expect(text(screen, 'probe-pharmacy-id')).toBe('pharmacy-1')
    expect(text(screen, 'probe-pharmacy-name')).toBe('Server Pharmacy')
    // Own keys only; the administrator token is never stored, and no
    // clinic-tenant key was written.
    const snapshot = tokenStore.snapshot()
    expect(snapshot[TOKEN_KEY]).toBe('pharmacy-device-token')
    expect(snapshot[CONFIG_KEY]).toContain(SERVER_URL)
    expect(JSON.parse(snapshot[META_KEY]).deviceId).toBe(deviceIdArg)
    expect(Object.values(snapshot).join(' ')).not.toContain(ADMIN_TOKEN)
    expect(snapshot[CLINIC_TOKEN_KEY]).toBeUndefined()
  })

  it('pushes a local pharmacy edit as an envelope under the pharmacy tenant', async () => {
    const serverDoc = basePharmacy('Server Pharmacy')
    const server = createFakeServer(serverDoc, 1)
    const { screen, persistence } = await setup({ local: serverDoc, server, enrolledServerVersion: 1 })
    await waitFor(() => expect(text(screen, 'probe-status')).toBe('synced'))

    addProductTarget = { sku: 'DOX-100', name: 'Doxycycline 100' }
    await fireEvent.press(screen.getByTestId('probe-add-product'))
    // The edit persists locally first (debounced), then Sync now pushes it.
    await waitFor(() => expect(persistence.snapshot()?.products.map((row) => row.sku)).toContain('DOX-100'), { timeout: 3000 })
    await act(async () => {
      await fireEvent.press(screen.getByTestId('probe-sync'))
    })
    await waitFor(() => expect(text(screen, 'probe-status')).toBe('synced'))
    expect(server.document().products.map((row) => row.sku)).toContain('DOX-100')
    // Envelope: pharmacy tenant id, empty clinic collections, no clinic data.
    const envelope = server.envelope() as unknown as { clinic: { id: string }; owners: unknown[]; pharmacy: PharmacyState }
    expect(envelope.clinic.id).toBe('pharmacy-1')
    expect(envelope.owners).toEqual([])
    expect(envelope.pharmacy.pharmacy.id).toBe('pharmacy-1')
  })

  it('surfaces a pharmacy conflict and keep-mine resolves it', async () => {
    const serverDoc = basePharmacy('Server Pharmacy')
    const server = createFakeServer(serverDoc, 1)
    const { screen } = await setup({ local: serverDoc, server, enrolledServerVersion: 1 })
    await waitFor(() => expect(text(screen, 'probe-status')).toBe('synced'))

    addProductTarget = { sku: 'DOX-100', name: 'Doxycycline 100' }
    await fireEvent.press(screen.getByTestId('probe-add-product'))
    await waitFor(() => expect(text(screen, 'probe-products')).toContain('DOX-100'))
    server.publish({ ...basePharmacy('Desktop Pharmacy'), products: [{ id: 'product-other', ...product('MET-500', 'Metronidazole 500'), version: 1 }] })

    await act(async () => {
      await fireEvent.press(screen.getByTestId('probe-sync'))
    })
    await waitFor(() => expect(text(screen, 'probe-status')).toBe('conflict'))
    expect(text(screen, 'probe-conflict-version')).toBe('2')
    // The P6 gate is closed while the conflict is unanswered.
    expect(text(screen, 'probe-authority')).toBe('false')
    // Local edits stay put behind the conflict.
    expect(text(screen, 'probe-products')).toContain('DOX-100')

    await act(async () => {
      await fireEvent.press(screen.getByTestId('probe-resolve-local'))
    })
    await waitFor(() => expect(text(screen, 'probe-status')).toBe('synced'))
    expect(text(screen, 'probe-authority')).toBe('true')
    expect(server.document().products.map((row) => row.sku)).toContain('DOX-100')
    expect(server.document().pharmacy.name).toBe('Server Pharmacy')
  })

  it('reports no sync authority while enrolled but unreachable', async () => {
    const serverDoc = basePharmacy('Server Pharmacy')
    const server = createFakeServer(serverDoc, 1)
    const failingTransport: PharmacyStoreDeps['transport'] = {
      pullDocument: async () => ({ ok: false, reason: 'network' }),
      pushDocument: async () => ({ ok: false, reason: 'network' }),
    }
    const { screen } = await setup({ local: serverDoc, server, enrolledServerVersion: 1, transport: failingTransport })
    await waitFor(() => expect(text(screen, 'probe-status')).toBe('failed'))
    expect(text(screen, 'probe-enrolled')).toBe('true')
    expect(text(screen, 'probe-authority')).toBe('false')
  })
})
