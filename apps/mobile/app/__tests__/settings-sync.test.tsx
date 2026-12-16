import { fireEvent, render, waitFor } from '@testing-library/react-native'
import { Text } from 'react-native'
import { createEmptyClinicState, type ClinicState, type PullFailure, type PullResult, type PushResult, type SyncConfig } from '@groundwork/clinic-core'
import SettingsScreen from '../(tabs)/settings'
import EnrollScreen from '../enroll'
import { createMemoryPersistence, createMemoryTokenStore, memoryReducerPorts } from '../../src/platform/memory'
import { MobileStoreProvider, useMobileStore, type MobileStoreDeps, type RegisterDevicePort } from '../../src/store/mobile-store'

const mockPush = jest.fn()
const mockBack = jest.fn()
const mockReplace = jest.fn()

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, back: mockBack, replace: mockReplace, canGoBack: () => true }),
}))

const ADMIN_TOKEN = 'admin-secret-never-stored'
const DEVICE_TOKEN = 'device-token-123'
const SERVER_URL = 'https://sync.example.test'

/** Probe so tests can wait for hydration and read the live device id /
 * configured server the real store holds. */
const StoreProbe = () => {
  const { hydrated, config, deviceId } = useMobileStore()
  return <Text testID="store-probe">{`${hydrated}:${deviceId ?? ''}:${config?.url ?? ''}`}</Text>
}

type PullOutcome = 'ok' | 'revoked'

const setupDeps = (registerImpl: RegisterDevicePort) => {
  let pullOutcome: PullOutcome = 'ok'
  const pullDocument = jest.fn(async (_config: SyncConfig): Promise<PullResult | PullFailure> =>
    pullOutcome === 'ok'
      ? { version: 1, document: null, updatedAt: '2026-01-02T03:04:05.000Z', clinicId: null }
      : { ok: false, reason: 'revoked' },
  )
  const pushDocument = jest.fn(async (): Promise<PushResult> => ({ ok: true, version: 1, duplicate: false }))
  const registerDevice = jest.fn(registerImpl)
  const tokenStore = createMemoryTokenStore()
  const initial: ClinicState = {
    ...createEmptyClinicState(() => 'clinic-1'),
    clinic: { id: 'clinic-1', name: 'Baan Sathorn Animal Clinic', timezone: 'Asia/Bangkok', currency: 'THB', setupComplete: true },
  }
  const persistence = createMemoryPersistence<ClinicState>(initial)
  const deps: MobileStoreDeps = {
    persistence,
    transport: { pullDocument, pushDocument },
    tokenStore,
    reducerPorts: { clock: { now: () => new Date('2026-01-02T03:04:05.000Z') }, id: memoryReducerPorts.id },
    reachability: { isOnline: () => true },
    registerDevice,
  }
  return {
    deps,
    persistence,
    tokenStore,
    pullDocument,
    registerDevice,
    setPullOutcome: (outcome: PullOutcome) => {
      pullOutcome = outcome
    },
  }
}

const renderSettingsAndEnroll = async (deps: MobileStoreDeps) => {
  const screen = await render(
    <MobileStoreProvider deps={deps}>
      <StoreProbe />
      <SettingsScreen />
      <EnrollScreen />
    </MobileStoreProvider>,
  )
  await waitFor(() => expect(screen.getByTestId('store-probe').props.children).toMatch(/^true:/))
  return screen
}

const enrollThroughModal = async (screen: Awaited<ReturnType<typeof render>>): Promise<void> => {
  await fireEvent.changeText(screen.getByTestId('enroll-url'), SERVER_URL)
  await fireEvent.changeText(screen.getByTestId('enroll-token'), ADMIN_TOKEN)
  await fireEvent.changeText(screen.getByTestId('enroll-name'), 'Front desk Phone')
  await fireEvent.press(screen.getByTestId('enroll-submit'))
}

describe('mobile Settings → Sync enrollment (R2)', () => {
  beforeEach(() => {
    mockPush.mockClear()
    mockBack.mockClear()
    mockReplace.mockClear()
  })

  it('shows sync off and opens the enroll modal from “Set up sync”', async () => {
    const { deps } = setupDeps(async () => ({ ok: true, token: DEVICE_TOKEN, deviceId: 'device-1' }))
    const screen = await renderSettingsAndEnroll(deps)

    expect(screen.getByText('Sync is off')).toBeTruthy()
    expect(screen.queryByTestId('settings-sync-off')).toBeNull()
    await fireEvent.press(screen.getByTestId('settings-setup-sync'))
    expect(mockPush).toHaveBeenCalledWith('/enroll')
  })

  it('enrolls write-then-forget: SecureStore gets the device token, never the administrator token, and the first pull runs', async () => {
    const { deps, tokenStore, pullDocument, registerDevice } = setupDeps(async (admin) => {
      expect(admin.token).toBe(ADMIN_TOKEN)
      return { ok: true, token: DEVICE_TOKEN, deviceId: 'device-1' }
    })
    const screen = await renderSettingsAndEnroll(deps)

    await enrollThroughModal(screen)

    await waitFor(() =>
      expect(screen.getByTestId('store-probe').props.children).toContain(`:${SERVER_URL}`),
    )
    expect(mockBack).toHaveBeenCalled()
    expect(registerDevice).toHaveBeenCalledWith(
      expect.objectContaining({ url: SERVER_URL, token: ADMIN_TOKEN, deviceName: 'Front desk Phone' }),
      'clinic-1',
      expect.any(String),
      'Front desk Phone',
    )
    const stored = Object.values(tokenStore.snapshot()).join('\n')
    expect(stored).toContain(DEVICE_TOKEN)
    expect(stored).not.toContain(ADMIN_TOKEN)
    // First pull ran immediately after enrollment, authorized with the
    // device token — the administrator token never reached the transport.
    await waitFor(() => expect(pullDocument).toHaveBeenCalled())
    const pullConfig = pullDocument.mock.calls[0][0] as SyncConfig
    expect(pullConfig.token).toBe(DEVICE_TOKEN)
    expect(pullConfig.url).toBe(SERVER_URL)
    // Settings now shows the configured device and the settled sync.
    expect(screen.getByText(SERVER_URL)).toBeTruthy()
    expect(screen.getByText('Front desk Phone')).toBeTruthy()
    const deviceId = String(screen.getByTestId('store-probe').props.children).split(':')[1]
    expect(screen.getByText(deviceId.slice(0, 8))).toBeTruthy()
    expect(screen.getByText('Last synced')).toBeTruthy()
    expect(screen.queryAllByText(/2026/).length).toBeGreaterThan(0)
    await waitFor(() => expect(screen.getByText('Synced')).toBeTruthy())
  })

  it('shows the administrator-token-refused copy and stores nothing', async () => {
    const { deps, tokenStore, pullDocument } = setupDeps(async () => ({
      ok: false,
      message: 'The administrator token was refused. Check it and try again.',
    }))
    const screen = await renderSettingsAndEnroll(deps)

    await enrollThroughModal(screen)

    await waitFor(() => expect(screen.getByTestId('enroll-error').props.children).toContain('administrator token was refused'))
    expect(Object.values(tokenStore.snapshot()).join('\n')).not.toContain(ADMIN_TOKEN)
    expect(pullDocument).not.toHaveBeenCalled()
    expect(mockBack).not.toHaveBeenCalled()
  })

  it('shows the server-unreachable copy and stores nothing', async () => {
    const { deps, tokenStore } = setupDeps(async () => ({
      ok: false,
      message: 'Could not reach the sync server. Check the server address and try again.',
    }))
    const screen = await renderSettingsAndEnroll(deps)

    await enrollThroughModal(screen)

    await waitFor(() => expect(screen.getByTestId('enroll-error').props.children).toContain('Could not reach the sync server'))
    expect(Object.values(tokenStore.snapshot()).join('\n')).not.toContain(ADMIN_TOKEN)
  })

  it('turning sync off clears config and token but keeps local records', async () => {
    const { deps, tokenStore, persistence } = setupDeps(async () => ({ ok: true, token: DEVICE_TOKEN, deviceId: 'device-1' }))
    const screen = await renderSettingsAndEnroll(deps)
    await enrollThroughModal(screen)
    await waitFor(() => expect(screen.getByTestId('settings-sync-off')).toBeTruthy())

    await fireEvent.press(screen.getByTestId('settings-sync-off'))

    await waitFor(() => expect(screen.getByText('Sync is off')).toBeTruthy())
    const stored = Object.values(tokenStore.snapshot()).join('\n')
    expect(stored).not.toContain(DEVICE_TOKEN)
    expect(stored).not.toContain(SERVER_URL)
    expect(screen.getByTestId('settings-setup-sync')).toBeTruthy()
    expect(persistence.snapshot()?.clinic.name).toBe('Baan Sathorn Animal Clinic')
  })

  it('shows revoked copy with a re-enroll action after the server revokes this device', async () => {
    const { deps, setPullOutcome } = setupDeps(async () => ({ ok: true, token: DEVICE_TOKEN, deviceId: 'device-1' }))
    const screen = await renderSettingsAndEnroll(deps)
    await enrollThroughModal(screen)
    await waitFor(() => expect(screen.getByText('Synced')).toBeTruthy())

    setPullOutcome('revoked')
    await fireEvent.press(screen.getByTestId('settings-sync-now'))

    await waitFor(() => expect(screen.getByTestId('settings-sync-revoked').props.children).toContain('revoked by an administrator'))
    await fireEvent.press(screen.getByTestId('settings-setup-sync-again'))
    expect(mockPush).toHaveBeenCalledWith('/enroll')
  })
})
