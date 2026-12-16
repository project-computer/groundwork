import { fireEvent, render, waitFor } from '@testing-library/react-native'
import { Pressable, Text } from 'react-native'
import { createEmptyClinicState, type ClinicState, type PersistencePort } from '@groundwork/clinic-core'
import { createMemoryTokenStore, memoryReducerPorts } from '../../platform/memory'
import {
  MobileStoreProvider,
  stableSaveError,
  useMobileStore,
  SAVE_ERROR_STORAGE_FULL,
  type AppLifecyclePort,
  type MobileStoreDeps,
} from '../mobile-store'

/**
 * Debounced persistence with an honest save status (R-2), driven through the
 * real reducer and a controllable persistence fake: saves can be held
 * (delayed), failed once, or failed with a low-storage error. The pairing
 * provider is the "relaunch" in the kill drill — unmounting before the
 * debounce fires is process death, and the fresh provider boots from
 * whatever the fake actually stored.
 */

interface FakePersistence {
  port: PersistencePort<ClinicState>
  snapshot: () => ClinicState | null
  calls: () => number
  failNextWith: (error: Error) => void
  holdSaves: () => void
  releaseSaves: () => void
}

const createFakePersistence = (initial: ClinicState): FakePersistence => {
  let stored: ClinicState | null = initial
  let saveCalls = 0
  let failure: Error | null = null
  let held: Promise<void> | null = null
  let releaseHeld: (() => void) | null = null
  return {
    port: {
      load: async () => stored,
      save: async (document) => {
        saveCalls += 1
        if (failure) {
          const error = failure
          failure = null
          throw error
        }
        if (held) await held
        stored = document
      },
    },
    snapshot: () => stored,
    calls: () => saveCalls,
    failNextWith: (error) => {
      failure = error
    },
    holdSaves: () => {
      held = new Promise<void>((resolve) => {
        releaseHeld = resolve
      })
    },
    releaseSaves: () => {
      releaseHeld?.()
      releaseHeld = null
      held = null
    },
  }
}

const createFakeLifecycle = (): { port: AppLifecyclePort; background: () => void } => {
  let handler: (() => void) | null = null
  return {
    port: {
      onBackground: (next) => {
        handler = next
        return () => {
          handler = null
        }
      },
    },
    background: () => handler?.(),
  }
}

const namedClinic = (name: string): ClinicState => ({
  ...createEmptyClinicState(() => 'clinic-1'),
  clinic: { id: 'clinic-1', name, timezone: 'Asia/Bangkok', currency: 'THB', setupComplete: true },
})

let renameTarget = ''
let backgroundProbe: (() => void) | null = null

const Probe = () => {
  const value = useMobileStore()
  return (
    <>
      <Text testID="probe-hydrated">{String(value.hydrated)}</Text>
      <Text testID="probe-name">{value.store.data.clinic.name}</Text>
      <Text testID="probe-save-status">{value.store.session.saveStatus}</Text>
      <Text testID="probe-save-error">{value.store.session.saveError ?? ''}</Text>
      <Pressable testID="probe-rename" onPress={() => value.dispatch({ type: 'clinicUpdate', patch: { name: renameTarget } })} />
      <Pressable testID="probe-retry" onPress={() => value.retrySave()} />
      <Pressable testID="probe-background" onPress={() => backgroundProbe?.()} />
    </>
  )
}

const renderStore = async (persistence: FakePersistence, lifecycle: ReturnType<typeof createFakeLifecycle>) => {
  backgroundProbe = () => lifecycle.background()
  const deps: MobileStoreDeps = {
    persistence: persistence.port,
    transport: {
      pullDocument: async () => ({ ok: false, reason: 'network' }),
      pushDocument: async () => ({ ok: false, reason: 'network' }),
    },
    tokenStore: createMemoryTokenStore(),
    reducerPorts: memoryReducerPorts,
    reachability: { isOnline: () => false },
    lifecycle: lifecycle.port,
  }
  const screen = await render(
    <MobileStoreProvider deps={deps}>
      <Probe />
    </MobileStoreProvider>,
  )
  await waitFor(() => expect(screen.getByTestId('probe-hydrated').props.children).toBe('true'))
  activeScreen = screen
  return screen
}

let activeScreen: Awaited<ReturnType<typeof render>> | null = null

const renameClinic = async (name: string): Promise<void> => {
  if (!activeScreen) throw new Error('store probe never rendered')
  renameTarget = name
  await fireEvent.press(activeScreen.getByTestId('probe-rename'))
}

/** Flushes passive effects (the debounce effect dispatching `saving`). */
const flushEffects = async (): Promise<void> => {
  await waitFor(() => expect(activeScreen?.getByTestId('probe-save-status').props.children).toBe('saving'))
}

describe('mobile store debounced persistence (R-2)', () => {
  it('does not write the hydrated document, then saves an edit once after the debounce', async () => {
    const persistence = createFakePersistence(namedClinic('Old Name'))
    const lifecycle = createFakeLifecycle()
    const screen = await renderStore(persistence, lifecycle)

    expect(persistence.calls()).toBe(0)
    expect(screen.getByTestId('probe-save-status').props.children).toBe('idle')

    await renameClinic('New Name')
    await renameClinic('Newest Name')
    // Still inside the 400 ms window: nothing written, status says saving.
    await waitFor(() => expect(screen.getByTestId('probe-save-status').props.children).toBe('saving'))
    expect(persistence.calls()).toBe(0)
    expect(screen.getByTestId('probe-name').props.children).toBe('Newest Name')

    await waitFor(() => expect(screen.getByTestId('probe-save-status').props.children).toBe('saved'), { timeout: 3000 })
    // The burst coalesced into one write of the latest document.
    expect(persistence.calls()).toBe(1)
    expect(persistence.snapshot()?.clinic.name).toBe('Newest Name')
    expect(screen.getByTestId('probe-save-error').props.children).toBe('')
  })

  it('kill inside the debounce window relaunches with the last persisted document, never a corrupt one', async () => {
    const persistence = createFakePersistence(namedClinic('Old Name'))
    const lifecycle = createFakeLifecycle()
    const screen = await renderStore(persistence, lifecycle)

    await renameClinic('New Name')
    await flushEffects()
    expect(persistence.calls()).toBe(0)
    expect(screen.getByTestId('probe-save-status').props.children).toBe('saving')

    // Process death before the debounce fires: the pending write never
    // lands (held here, discarded with the killed process's timer — the
    // first tree is unmounted by cleanup at test end), so a relaunch over
    // the same store boots from the last persisted document: the old
    // value, whole and valid, never empty or half-written.
    persistence.holdSaves()
    const relaunched = await renderStore(persistence, lifecycle)
    expect(persistence.snapshot()?.clinic.name).toBe('Old Name')
    expect(persistence.snapshot()?.clinic.id).toBe('clinic-1')
    expect(relaunched.getByTestId('probe-name').props.children).toBe('Old Name')
  })

  it('backgrounding the app flushes the pending save immediately', async () => {
    const persistence = createFakePersistence(namedClinic('Old Name'))
    const lifecycle = createFakeLifecycle()
    const screen = await renderStore(persistence, lifecycle)

    await renameClinic('New Name')
    await flushEffects()
    expect(persistence.calls()).toBe(0)

    await fireEvent.press(screen.getByTestId('probe-background'))

    await waitFor(() => expect(screen.getByTestId('probe-save-status').props.children).toBe('saved'), { timeout: 3000 })
    expect(persistence.snapshot()?.clinic.name).toBe('New Name')
  })

  it('a delayed save never claims saved early, and lands when released', async () => {
    const persistence = createFakePersistence(namedClinic('Old Name'))
    const lifecycle = createFakeLifecycle()
    const screen = await renderStore(persistence, lifecycle)

    persistence.holdSaves()
    await renameClinic('New Name')
    await waitFor(() => expect(persistence.calls()).toBe(1), { timeout: 3000 })
    expect(screen.getByTestId('probe-save-status').props.children).toBe('saving')
    expect(persistence.snapshot()?.clinic.name).toBe('Old Name')

    persistence.releaseSaves()
    await waitFor(() => expect(screen.getByTestId('probe-save-status').props.children).toBe('saved'), { timeout: 3000 })
    expect(persistence.snapshot()?.clinic.name).toBe('New Name')
  })

  it('a failed save shows failed, keeps the document in memory, and recovers on retry', async () => {
    const persistence = createFakePersistence(namedClinic('Old Name'))
    const lifecycle = createFakeLifecycle()
    const screen = await renderStore(persistence, lifecycle)

    persistence.failNextWith(new Error('disk went away'))
    await renameClinic('New Name')

    await waitFor(() => expect(screen.getByTestId('probe-save-status').props.children).toBe('failed'), { timeout: 3000 })
    expect(screen.getByTestId('probe-save-error').props.children).toBe('disk went away')
    // In memory the edit survives; on disk the old document is untouched.
    expect(screen.getByTestId('probe-name').props.children).toBe('New Name')
    expect(persistence.snapshot()?.clinic.name).toBe('Old Name')

    await fireEvent.press(screen.getByTestId('probe-retry'))
    await waitFor(() => expect(screen.getByTestId('probe-save-status').props.children).toBe('saved'), { timeout: 3000 })
    expect(persistence.snapshot()?.clinic.name).toBe('New Name')
    expect(screen.getByTestId('probe-save-error').props.children).toBe('')
  })

  it('a low-storage failure surfaces the stable storage.full code (R-10)', async () => {
    const persistence = createFakePersistence(namedClinic('Old Name'))
    const lifecycle = createFakeLifecycle()
    const screen = await renderStore(persistence, lifecycle)

    persistence.failNextWith(new Error('ENOSPC: no space left on device'))
    await renameClinic('New Name')

    await waitFor(() => expect(screen.getByTestId('probe-save-status').props.children).toBe('failed'), { timeout: 3000 })
    expect(screen.getByTestId('probe-save-error').props.children).toBe(SAVE_ERROR_STORAGE_FULL)
    expect(persistence.snapshot()?.clinic.name).toBe('Old Name')
  })

  it('stableSaveError maps storage-shaped messages and passes others through', () => {
    expect(stableSaveError(new Error('ENOSPC: no space left on device'))).toBe('storage.full')
    expect(stableSaveError(new Error('quota exceeded'))).toBe('storage.full')
    expect(stableSaveError(new Error('SQLITE_FULL'))).toBe('storage.full')
    expect(stableSaveError(new Error('disk went away'))).toBe('disk went away')
    expect(stableSaveError('plain string failure')).toBe('plain string failure')
  })
})
