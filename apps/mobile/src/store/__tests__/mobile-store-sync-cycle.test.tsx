import { act, render, waitFor } from '@testing-library/react-native'
import { Text } from 'react-native'
import {
  createEmptyClinicState,
  type ClinicState,
  type PullFailure,
  type PullResult,
  type PushResult,
  type SyncConfig,
} from '@groundwork/clinic-core'
import TodayScreen from '../../../app/(tabs)/index'
import { createMemoryPersistence, createMemoryTokenStore, memoryReducerPorts } from '../../platform/memory'
import { MobileStoreProvider, useMobileStore, type MobileStoreDeps } from '../mobile-store'
import type { SyncTriggerSources } from '../sync-cycle'

const CONFIG_KEY = 'vetcare:mobile:sync:config:v1'
const TOKEN_KEY = 'vetcare:mobile:sync:token:v1'
const META_KEY = 'vetcare:mobile:sync:meta:v1'

/** Fake AppState/NetInfo sources: emitting updates the flag the
 * reachability port reads first, like the real platform adapters. */
const createFakeSources = (initialOnline = true) => {
  let online = initialOnline
  const foregroundListeners = new Set<(active: boolean) => void>()
  const onlineListeners = new Set<(online: boolean) => void>()
  const sources: SyncTriggerSources = {
    subscribeForeground: (listener) => {
      foregroundListeners.add(listener)
      return () => {
        foregroundListeners.delete(listener)
      }
    },
    subscribeOnline: (listener) => {
      onlineListeners.add(listener)
      return () => {
        onlineListeners.delete(listener)
      }
    },
  }
  return {
    sources,
    isOnline: (): boolean => online,
    emitForeground: (active: boolean): void => {
      foregroundListeners.forEach((listener) => listener(active))
    },
    emitOnline: (next: boolean): void => {
      online = next
      onlineListeners.forEach((listener) => listener(next))
    },
  }
}

const StatusProbe = () => {
  const { hydrated, store } = useMobileStore()
  return <Text testID="sync-status">{`${hydrated}:${store.session.syncStatus}`}</Text>
}

const setup = async (initialOnline = true) => {
  const fake = createFakeSources(initialOnline)
  const pullDocument = jest.fn(
    async (_config: SyncConfig): Promise<PullResult | PullFailure> => ({
      version: 1,
      document: null,
      updatedAt: '2026-01-02T03:04:05.000Z',
      clinicId: null,
    }),
  )
  const pushDocument = jest.fn(async (): Promise<PushResult> => ({ ok: true, version: 1, duplicate: false }))
  const tokenStore = createMemoryTokenStore()
  await tokenStore.setToken(CONFIG_KEY, JSON.stringify({ url: 'https://sync.example.test', deviceName: 'Phone' }))
  await tokenStore.setToken(TOKEN_KEY, 'device-token-123')
  await tokenStore.setToken(META_KEY, JSON.stringify({ deviceId: 'device-1', serverVersion: 1, dirty: false }))
  const initial: ClinicState = {
    ...createEmptyClinicState(() => 'clinic-1'),
    clinic: { id: 'clinic-1', name: 'Baan Sathorn Animal Clinic', timezone: 'Asia/Bangkok', currency: 'THB', setupComplete: true },
  }
  const deps: MobileStoreDeps = {
    persistence: createMemoryPersistence<ClinicState>(initial),
    transport: { pullDocument, pushDocument },
    tokenStore,
    reducerPorts: { clock: { now: () => new Date('2026-01-02T03:04:05.000Z') }, id: memoryReducerPorts.id },
    reachability: { isOnline: fake.isOnline },
    syncTriggers: fake.sources,
  }
  const screen = await render(
    <MobileStoreProvider deps={deps}>
      <StatusProbe />
      <TodayScreen />
    </MobileStoreProvider>,
  )
  await waitFor(() => expect(screen.getByTestId('sync-status').props.children).toBe('true:synced'))
  return { fake, pullDocument, screen }
}

const statusOf = (screen: Awaited<ReturnType<typeof setup>>['screen']): string =>
  String(screen.getByTestId('sync-status').props.children).split(':')[1]

describe('mobile sync cycle wiring (R3)', () => {
  it('pulls on open, then again on foreground (background → active)', async () => {
    const { fake, pullDocument } = await setup()
    expect(pullDocument).toHaveBeenCalledTimes(1)
    await act(async () => {
      fake.emitForeground(false)
      fake.emitForeground(true)
    })
    await waitFor(() => expect(pullDocument).toHaveBeenCalledTimes(2))
  })

  it('settles offline with no network attempt, and pulls (debounced) when connectivity returns', async () => {
    const { fake, pullDocument, screen } = await setup()
    await act(async () => {
      fake.emitOnline(false)
    })
    await waitFor(() => expect(statusOf(screen)).toBe('offline'))
    const callsWhileOffline = pullDocument.mock.calls.length
    await act(async () => {
      fake.emitForeground(true)
    })
    expect(pullDocument.mock.calls.length).toBe(callsWhileOffline)
    await act(async () => {
      fake.emitOnline(true)
    })
    await waitFor(() => expect(pullDocument.mock.calls.length).toBeGreaterThan(callsWhileOffline))
    await waitFor(() => expect(statusOf(screen)).toBe('synced'))
  })

  it('pull-to-refresh on Today runs a sync', async () => {
    const { pullDocument, screen } = await setup()
    const scrollView = screen.getByTestId('screen-scroll')
    const refreshControl = scrollView.props.refreshControl as { props: { onRefresh: () => void; refreshing: boolean } }
    expect(refreshControl.props.refreshing).toBe(false)
    await act(async () => {
      refreshControl.props.onRefresh()
    })
    await waitFor(() => expect(pullDocument.mock.calls.length).toBeGreaterThan(1))
  })

  it('stops polling while backgrounded', async () => {
    const { fake, pullDocument } = await setup()
    jest.useFakeTimers()
    try {
      const calls = pullDocument.mock.calls.length
      await act(async () => {
        fake.emitForeground(false)
      })
      jest.advanceTimersByTime(180_000)
      await Promise.resolve()
      expect(pullDocument.mock.calls.length).toBe(calls)
      await act(async () => {
        fake.emitForeground(true)
      })
      expect(pullDocument.mock.calls.length).toBe(calls + 1)
    } finally {
      jest.useRealTimers()
    }
  })
})
