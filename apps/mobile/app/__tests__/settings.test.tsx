import { fireEvent, render, waitFor } from '@testing-library/react-native'
import { Text } from 'react-native'
import { createEmptyClinicState, type ClinicState } from '@groundwork/clinic-core'
import SettingsScreen from '../(tabs)/settings'
import { createMemoryPersistence, createMemoryTokenStore, memoryReducerPorts } from '../../src/platform/memory'
import { MobileStoreProvider, useMobileStore, type MobileStoreDeps } from '../../src/store/mobile-store'

/** Reads the live store so the test can observe the reducer's clinic name
 * and save status while driving the real Settings screen. */
const StoreProbe = () => {
  const { hydrated, store } = useMobileStore()
  return <Text testID="store-probe">{`${hydrated}:${store.data.clinic.name}:${store.session.saveStatus}`}</Text>
}

const namedClinic = (name: string): ClinicState => ({
  ...createEmptyClinicState(() => 'clinic-1'),
  clinic: { id: 'clinic-1', name, timezone: 'Asia/Bangkok', currency: 'THB', setupComplete: true },
})

const renderSettings = async (initial: ClinicState) => {
  const persistence = createMemoryPersistence<ClinicState>(initial)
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
      <StoreProbe />
      <SettingsScreen />
    </MobileStoreProvider>,
  )
  await waitFor(() => expect(screen.getByTestId('store-probe').props.children).toMatch(/^true:/))
  return { persistence, screen }
}

describe('mobile settings clinic-name edit (R-2 thin path)', () => {
  it('renames the clinic through the reducer and persists it with a saved status', async () => {
    const { persistence, screen } = await renderSettings(namedClinic('Old Name'))

    expect(screen.getByTestId('settings-clinic-name').props.value).toBe('Old Name')
    await fireEvent.changeText(screen.getByTestId('settings-clinic-name'), 'New Name')
    await fireEvent.press(screen.getByTestId('settings-save-clinic-name'))

    await waitFor(() => expect(screen.getByTestId('store-probe').props.children).toBe('true:New Name:saving'))
    await waitFor(() => expect(persistence.snapshot()?.clinic.name).toBe('New Name'), { timeout: 3000 })
    await waitFor(() => expect(screen.getByTestId('store-probe').props.children).toBe('true:New Name:saved'), { timeout: 3000 })
    expect(persistence.snapshot()?.audit[0]?.action).toBe('clinic.update')
  })

  it('refuses an empty clinic name and changes nothing', async () => {
    const { persistence, screen } = await renderSettings(namedClinic('Old Name'))

    await fireEvent.changeText(screen.getByTestId('settings-clinic-name'), '   ')
    await fireEvent.press(screen.getByTestId('settings-save-clinic-name'))

    expect(screen.getByText('Give the clinic a name.')).toBeTruthy()
    expect(screen.getByTestId('store-probe').props.children).toBe('true:Old Name:idle')
    expect(persistence.snapshot()?.clinic.name).toBe('Old Name')
  })
})
