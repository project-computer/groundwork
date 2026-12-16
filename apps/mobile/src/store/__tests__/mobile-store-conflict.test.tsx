import { act, fireEvent, render, waitFor } from '@testing-library/react-native'
import { Pressable, Text } from 'react-native'
import {
  createEmptyClinicState,
  type ClinicState,
  type PullFailure,
  type PullResult,
  type PushResult,
  type SyncConfig,
  type SyncMeta,
} from '@groundwork/clinic-core'
import { SyncConflictSheet } from '../../components/sync-conflict-sheet'
import { createMemoryPersistence, createMemoryTokenStore, memoryReducerPorts } from '../../platform/memory'
import { MobileStoreProvider, useMobileStore, type MobileStoreDeps } from '../mobile-store'

/** Real store wiring against an in-memory versioned server (W7). */

const CONFIG_KEY = 'vetcare:mobile:sync:config:v1'
const TOKEN_KEY = 'vetcare:mobile:sync:token:v1'
const META_KEY = 'vetcare:mobile:sync:meta:v1'

interface FakeServer {
  transport: MobileStoreDeps['transport']
  document: () => ClinicState
  version: () => number
  /** Desktop publishes while the phone is away. */
  publish: (document: ClinicState) => void
  pushCalls: () => number
}

const createFakeServer = (initial: ClinicState, initialVersion = 1): FakeServer => {
  let version = initialVersion
  let stored: ClinicState = initial
  let pushes = 0
  return {
    transport: {
      pullDocument: async (_config: SyncConfig, clinicId: string | null, since: number): Promise<PullResult | PullFailure> => {
        if (since >= version) return { version, document: null, updatedAt: null, clinicId: stored.clinic.id }
        return { version, document: stored, updatedAt: null, clinicId: clinicId ?? stored.clinic.id }
      },
      pushDocument: async (_config: SyncConfig, meta: SyncMeta, _requestId: string, document: unknown): Promise<PushResult> => {
        pushes += 1
        if (meta.serverVersion !== version) return { ok: false, reason: 'conflict', version }
        stored = document as ClinicState
        version += 1
        return { ok: true, version, duplicate: false }
      },
    },
    document: () => stored,
    version: () => version,
    publish: (document) => {
      stored = document
      version += 1
    },
    pushCalls: () => pushes,
  }
}

const baseClinic = (): ClinicState => ({
  ...createEmptyClinicState(() => 'clinic-1'),
  clinic: { id: 'clinic-1', name: 'Baan Sathorn Animal Clinic', timezone: 'Asia/Bangkok', currency: 'THB', setupComplete: true },
  owners: [{ id: 'owner-1', name: 'Nan', phone: '0810000000', version: 1 }],
  audit: [],
})

const ownerNames = (document: ClinicState): string[] => document.owners.map((owner) => owner.name).toSorted()

let addOwnerTarget = { id: 'owner-phone', name: 'Phone Owner' }

const Probe = () => {
  const { store, dispatch, resolveSync, retrySync, syncNow } = useMobileStore()
  const conflict = store.session.syncConflict
  return (
    <>
      <Text testID="probe-status">{store.session.syncStatus}</Text>
      <Text testID="probe-owners">{store.data.owners.map((owner) => owner.name).join(',')}</Text>
      <Text testID="probe-server-version">{store.session.serverVersion ?? ''}</Text>
      <Pressable
        testID="probe-add-owner"
        onPress={() => dispatch({ type: 'ownerCreate', owner: { id: addOwnerTarget.id, name: addOwnerTarget.name, phone: '0899999999' } })}
      />
      <Pressable testID="probe-sync" onPress={() => void syncNow()} />
      <SyncConflictSheet
        visible={store.session.syncStatus === 'conflict' && !!conflict}
        localDocument={store.data}
        serverDocument={conflict?.document ?? null}
        onClose={() => undefined}
        onResolve={(choice) => void resolveSync(choice)}
        onTryAgain={() => void retrySync()}
      />
    </>
  )
}

const setup = async () => {
  const base = baseClinic()
  const server = createFakeServer(base)
  const tokenStore = createMemoryTokenStore()
  await tokenStore.setToken(CONFIG_KEY, JSON.stringify({ url: 'https://sync.example.test', deviceName: 'Phone' }))
  await tokenStore.setToken(TOKEN_KEY, 'device-token-123')
  await tokenStore.setToken(META_KEY, JSON.stringify({ deviceId: 'device-phone', serverVersion: 1, dirty: false }))
  const deps: MobileStoreDeps = {
    persistence: createMemoryPersistence<ClinicState>(base),
    transport: server.transport,
    tokenStore,
    reducerPorts: { clock: { now: () => new Date('2026-01-02T03:04:05.000Z') }, id: memoryReducerPorts.id },
    reachability: { isOnline: () => true },
  }
  const screen = await render(
    <MobileStoreProvider deps={deps}>
      <Probe />
    </MobileStoreProvider>,
  )
  await waitFor(() => expect(screen.getByTestId('probe-status').props.children).toBe('synced'))
  return { base, server, screen, tokenStore }
}

/** Phone edits, desktop publishes v2, phone syncs into a conflict. */
const conflictedPhone = async () => {
  const ctx = await setup()
  addOwnerTarget = { id: 'owner-phone', name: 'Phone Owner' }
  await fireEvent.press(ctx.screen.getByTestId('probe-add-owner'))
  ctx.server.publish({ ...ctx.base, owners: [...ctx.base.owners, { id: 'owner-desktop', name: 'Desktop Owner', phone: '0822222222', version: 1 }, { id: 'owner-desktop-2', name: 'Second Desktop Owner', phone: '0833333333', version: 1 }] })
  await act(async () => {
    await fireEvent.press(ctx.screen.getByTestId('probe-sync'))
  })
  await waitFor(() => expect(ctx.screen.getByTestId('probe-status').props.children).toBe('conflict'))
  return ctx
}

describe('mobile push + conflict sheet (W7)', () => {
  it('pushes an unacknowledged edit inside syncNow when there is no conflict', async () => {
    const { base, server, screen } = await setup()
    addOwnerTarget = { id: 'owner-phone', name: 'Phone Owner' }
    await fireEvent.press(screen.getByTestId('probe-add-owner'))
    await act(async () => {
      await fireEvent.press(screen.getByTestId('probe-sync'))
    })
    await waitFor(() => expect(screen.getByTestId('probe-status').props.children).toBe('synced'))
    expect(ownerNames(server.document())).toEqual(['Nan', 'Phone Owner'])
    expect(server.version()).toBe(2)
    void base
  })

  it('shows the conflict with both copies intact and never auto-resolves it', async () => {
    const { server, screen } = await conflictedPhone()

    // Sheet open; local edits intact, server untouched.
    expect(screen.getByText('Sync conflict: another device changed the clinic data')).toBeTruthy()
    expect(screen.getByText('This device: 2 · Other device: 3')).toBeTruthy()
    expect(screen.getByText('Audit events')).toBeTruthy()
    expect(String(screen.getByTestId('probe-owners').props.children)).toContain('Phone Owner')
    expect(String(screen.getByTestId('probe-owners').props.children)).not.toContain('Desktop Owner')
    // The server still holds only the desktop edit.
    expect(ownerNames(server.document())).toEqual(['Desktop Owner', 'Nan', 'Second Desktop Owner'])

    // No further push while unanswered.
    const pushes = server.pushCalls()
    await act(async () => {
      await fireEvent.press(screen.getByTestId('probe-sync'))
    })
    expect(server.pushCalls()).toBe(pushes)
    expect(screen.getByTestId('probe-status').props.children).toBe('conflict')
  })

  it('"Keep this device\'s version" pushes over the conflicting version', async () => {
    const { server, screen, tokenStore } = await conflictedPhone()

    await fireEvent.press(screen.getByTestId('sync-conflict-keep-mine'))

    await waitFor(() => expect(screen.getByTestId('probe-status').props.children).toBe('synced'))
    expect(ownerNames(server.document())).toEqual(['Nan', 'Phone Owner'])
    expect(server.version()).toBe(3)
    const meta = JSON.parse(tokenStore.snapshot()[META_KEY]) as { serverVersion: number; dirty: boolean }
    expect(meta).toMatchObject({ serverVersion: 3, dirty: false })
  })

  it('"Use the other device\'s version" confirms, then drops the local edits', async () => {
    const { server, screen, tokenStore } = await conflictedPhone()

    await fireEvent.press(screen.getByTestId('sync-conflict-use-theirs'))
    // Confirm step: still conflicted.
    expect(screen.getByTestId('probe-status').props.children).toBe('conflict')
    expect(ownerNames(server.document())).toEqual(['Desktop Owner', 'Nan', 'Second Desktop Owner'])

    await fireEvent.press(screen.getByTestId('sync-conflict-confirm-server'))

    await waitFor(() => expect(screen.getByTestId('probe-status').props.children).toBe('synced'))
    expect(String(screen.getByTestId('probe-owners').props.children)).toContain('Desktop Owner')
    expect(String(screen.getByTestId('probe-owners').props.children)).not.toContain('Phone Owner')
    // Phone edit never reached the server.
    expect(ownerNames(server.document())).toEqual(['Desktop Owner', 'Nan', 'Second Desktop Owner'])
    const meta = JSON.parse(tokenStore.snapshot()[META_KEY]) as { serverVersion: number; dirty: boolean }
    expect(meta).toMatchObject({ serverVersion: 2, dirty: false })
  })
})
