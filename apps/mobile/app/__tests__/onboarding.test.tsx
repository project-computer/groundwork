import { fireEvent, render, waitFor } from '@testing-library/react-native'
import { Text } from 'react-native'
import { createEmptyClinicState, type ClinicState } from '@groundwork/clinic-core'
import OnboardingScreen from '../onboarding'
import { createMemoryPersistence, createMemoryTokenStore, memoryReducerPorts } from '../../src/platform/memory'
import { MobileStoreProvider, useMobileStore, type MobileStoreDeps } from '../../src/store/mobile-store'

/** Reads the live store so the test can wait for hydration and observe
 * the clinic the real reducer produced. */
const StoreProbe = () => {
  const { hydrated, store } = useMobileStore()
  return <Text testID="store-probe">{`${hydrated}:${store.data.clinic.name}`}</Text>
}

const renderOnboarding = async (initial: ClinicState | null = null) => {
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
      <OnboardingScreen />
    </MobileStoreProvider>,
  )
  await waitFor(() => expect(screen.getByTestId('store-probe').props.children).toMatch(/^true:/))
  return { persistence, screen }
}

describe('mobile onboarding (ADR-0046)', () => {
  it('refuses an empty or whitespace clinic name and creates nothing', async () => {
    const { persistence, screen } = await renderOnboarding()

    await fireEvent.press(screen.getByTestId('onboarding-start'))
    expect(screen.getByText('Give the clinic a name to continue.')).toBeTruthy()

    await fireEvent.changeText(screen.getByTestId('onboarding-name'), '   ')
    await fireEvent.press(screen.getByTestId('onboarding-start'))
    expect(screen.getByText('Give the clinic a name to continue.')).toBeTruthy()
    expect(screen.getByTestId('store-probe').props.children).toBe('true:')
    // Nothing was created: the refused edit never committed, and the empty
    // initial document is not written until the first real change (the
    // debounced persist effect skips the already-saved document).
    expect(persistence.snapshot()?.clinic.name ?? '').toBe('')
  })

  it('creates the clinic through the real reducer and persists it', async () => {
    const { persistence, screen } = await renderOnboarding()

    await fireEvent.changeText(screen.getByTestId('onboarding-name'), 'Baan Sathorn Animal Clinic')
    await fireEvent.changeText(screen.getByTestId('onboarding-phone'), '02 234 5678')
    await fireEvent.changeText(screen.getByTestId('onboarding-address'), '128 Charoen Krung Rd, Bang Rak, Bangkok 10500')
    await fireEvent.changeText(screen.getByTestId('onboarding-timezone'), 'Asia/Bangkok')
    await fireEvent.press(screen.getByTestId('onboarding-start'))

    await waitFor(() => expect(screen.getByTestId('store-probe').props.children).toBe('true:Baan Sathorn Animal Clinic'))
    await waitFor(() =>
      expect(persistence.snapshot()?.clinic).toMatchObject({
        name: 'Baan Sathorn Animal Clinic',
        phone: '02 234 5678',
        address: '128 Charoen Krung Rd, Bang Rak, Bangkok 10500',
        timezone: 'Asia/Bangkok',
        setupComplete: true,
      }),
    )
    // The real reducer committed (and audited) the clinicUpdate.
    expect(persistence.snapshot()?.audit[0]?.action).toBe('clinic.update')
  })

  it('keeps the named clinic on relaunch (a fresh provider over the persisted document)', async () => {
    const persisted: ClinicState = {
      ...createEmptyClinicState(() => 'clinic-1'),
      clinic: { id: 'clinic-1', name: 'Baan Sathorn Animal Clinic', timezone: 'Asia/Bangkok', currency: 'THB', setupComplete: true },
    }
    const { screen } = await renderOnboarding(persisted)
    // gateRoute(true, this name) is 'app' (covered in gate.test.ts), so
    // the gate routes a relaunch straight to the tabs, never onboarding.
    expect(screen.getByTestId('store-probe').props.children).toBe('true:Baan Sathorn Animal Clinic')
  })
})
