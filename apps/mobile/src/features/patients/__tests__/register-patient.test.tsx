import { fireEvent, render, waitFor } from '@testing-library/react-native'
import { Text } from 'react-native'
import { createEmptyClinicState, type ClinicState, type PersistencePort } from '@groundwork/clinic-core'
import { RegisterPatient } from '../register-patient'
import { createMemoryPersistence, createMemoryTokenStore, memoryReducerPorts } from '../../../platform/memory'
import { MobileStoreProvider, useMobileStore, type MobileStoreDeps } from '../../../store/mobile-store'

/** Reads the live store so tests can wait for hydration and observe the
 * owners/patients the real reducer produced (onboarding-test pattern). */
const StoreProbe = () => {
  const { hydrated, store } = useMobileStore()
  const patients = store.data.patients.map((patient) => `${patient.name}@${patient.mrn}`).join(',')
  return (
    <Text testID="store-probe">{`${hydrated}:${store.data.clinic.name}:${store.data.owners.length}:${patients}`}</Text>
  )
}

const seededState = (patch: Partial<ClinicState> = {}): ClinicState => ({
  ...createEmptyClinicState(() => 'clinic-1'),
  clinic: { id: 'clinic-1', name: 'Test Clinic', timezone: 'Asia/Bangkok', currency: 'THB', setupComplete: true },
  ...patch,
})

const offlineDeps = (persistence: PersistencePort<ClinicState>): MobileStoreDeps => ({
  persistence,
  transport: {
    pullDocument: async () => ({ ok: false, reason: 'network' }),
    pushDocument: async () => ({ ok: false, reason: 'network' }),
  },
  tokenStore: createMemoryTokenStore(),
  reducerPorts: memoryReducerPorts,
  reachability: { isOnline: () => false },
})

const renderRegister = async (initial: ClinicState | null = null, persistence = createMemoryPersistence<ClinicState>(initial)) => {
  const onRegistered = jest.fn()
  const onCancel = jest.fn()
  const screen = await render(
    <MobileStoreProvider deps={offlineDeps(persistence)}>
      <StoreProbe />
      <RegisterPatient onRegistered={onRegistered} onCancel={onCancel} />
    </MobileStoreProvider>,
  )
  await waitFor(() => expect(screen.getByTestId('store-probe').props.children).toMatch(/^true:/))
  return { persistence, screen, onRegistered, onCancel }
}

const fillNewOwnerPatient = async (screen: Awaited<ReturnType<typeof renderRegister>>['screen']): Promise<void> => {
  await fireEvent.changeText(screen.getByTestId('register-owner-name'), 'Kanya Srisuk')
  await fireEvent.changeText(screen.getByTestId('register-owner-phone'), '0810000000')
  await fireEvent.changeText(screen.getByTestId('register-owner-email'), 'kanya@example.com')
  await fireEvent.changeText(screen.getByTestId('register-owner-address'), '12 Silom Rd, Bangkok')
  await fireEvent.changeText(screen.getByTestId('register-patient-name'), 'Moo Daeng')
  await fireEvent.press(screen.getByTestId('register-species-Cat'))
  await fireEvent.changeText(screen.getByTestId('register-breed'), 'Thai Ridgeback')
  await fireEvent.press(screen.getByTestId('register-sex-Female'))
  await fireEvent.changeText(screen.getByTestId('register-birth-date'), '2021-03-12')
  await fireEvent.changeText(screen.getByTestId('register-weight'), '4.2')
  await fireEvent.changeText(screen.getByTestId('register-microchip'), '900123000456789')
  await fireEvent.changeText(screen.getByTestId('register-allergies'), 'Chicken, Dust')
  await fireEvent.changeText(screen.getByTestId('register-medical-alerts'), 'Heart murmur')
}

describe('RegisterPatient (mobile Owner + Patient registration)', () => {
  it('registers a new Owner + Patient through the real reducer and persists it offline', async () => {
    const { persistence, screen, onRegistered } = await renderRegister(seededState())
    await fillNewOwnerPatient(screen)

    await fireEvent.press(screen.getByTestId('register-submit'))

    expect(onRegistered).toHaveBeenCalledTimes(1)
    const year = new Date().getFullYear()
    await waitFor(() => expect(persistence.snapshot()?.patients).toHaveLength(1))
    const saved = persistence.snapshot()
    expect(saved?.owners).toHaveLength(1)
    expect(saved?.owners[0]).toMatchObject({
      name: 'Kanya Srisuk',
      phone: '0810000000',
      email: 'kanya@example.com',
      address: '12 Silom Rd, Bangkok',
    })
    expect(saved?.patients[0]).toMatchObject({
      ownerId: saved?.owners[0].id,
      mrn: `PT-${year}-0001`,
      name: 'Moo Daeng',
      species: 'Cat',
      breed: 'Thai Ridgeback',
      sex: 'Female',
      birthDate: '2021-03-12',
      weightKg: '4.2',
      microchip: '900123000456789',
      allergies: ['Chicken', 'Dust'],
      medicalAlerts: ['Heart murmur'],
    })
    expect(onRegistered).toHaveBeenCalledWith(saved?.patients[0].id)
    // The real reducer audited both creations, newest first.
    expect(saved?.audit.map((event) => event.action)).toEqual(['patient.create', 'owner.create'])
  })

  it('shows the minted MRN after a relaunch over the persisted document', async () => {
    const persistence = createMemoryPersistence<ClinicState>(seededState())
    const first = await renderRegister(null, persistence)
    await fillNewOwnerPatient(first.screen)
    await fireEvent.press(first.screen.getByTestId('register-submit'))
    await waitFor(() => expect(persistence.snapshot()?.patients).toHaveLength(1))
    const mrn = persistence.snapshot()?.patients[0].mrn
    await first.screen.unmount()

    const relaunched = await render(
      <MobileStoreProvider deps={offlineDeps(persistence)}>
        <StoreProbe />
      </MobileStoreProvider>,
    )
    await waitFor(() => expect(relaunched.getByTestId('store-probe').props.children).toContain(`Moo Daeng@${mrn}`))
    expect(persistence.snapshot()?.patients[0].mrn).toMatch(/^PT-\d{4}-0001$/)
    await relaunched.unmount()
  })

  it('refuses a duplicate microchip with the web message and creates nothing — not even the Owner', async () => {
    const initial = seededState({
      owners: [{ id: 'o1', name: 'Ann Lee', phone: '081', version: 1 }],
      patients: [
        {
          id: 'p1',
          ownerId: 'o1',
          mrn: `PT-${new Date().getFullYear()}-0001`,
          name: 'Milo',
          species: 'Dog',
          breed: '',
          sex: 'Male',
          birthDate: '2024-01-01',
          microchip: '900123',
          allergies: [],
          medicalAlerts: [],
          version: 1,
        },
      ],
    })
    const { persistence, screen, onRegistered } = await renderRegister(initial)

    await fireEvent.press(screen.getByText('New owner'))
    await fireEvent.changeText(screen.getByTestId('register-owner-name'), 'New Person')
    await fireEvent.changeText(screen.getByTestId('register-owner-phone'), '0899999999')
    await fireEvent.changeText(screen.getByTestId('register-patient-name'), 'Copycat')
    await fireEvent.changeText(screen.getByTestId('register-microchip'), '900123')
    await fireEvent.press(screen.getByTestId('register-submit'))

    expect(screen.getByTestId('register-error').props.children).toBe('A patient with that microchip number already exists.')
    expect(onRegistered).not.toHaveBeenCalled()
    expect(persistence.snapshot()?.patients).toHaveLength(1)
    expect(persistence.snapshot()?.owners).toHaveLength(1)
    expect(persistence.snapshot()?.owners[0].name).toBe('Ann Lee')
  })

  it('links the Patient to a picked existing Owner instead of duplicating the Owner', async () => {
    const initial = seededState({
      owners: [
        { id: 'o1', name: 'Ann Lee', phone: '081', version: 1 },
        { id: 'o2', name: 'Boram Kim', phone: '082', version: 1 },
      ],
    })
    const { persistence, screen, onRegistered } = await renderRegister(initial)

    await fireEvent.press(screen.getByTestId('register-owner-option-o2'))
    await fireEvent.changeText(screen.getByTestId('register-patient-name'), 'Luna')
    await fireEvent.press(screen.getByTestId('register-submit'))

    expect(onRegistered).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(persistence.snapshot()?.patients).toHaveLength(1))
    const saved = persistence.snapshot()
    expect(saved?.owners).toHaveLength(2)
    expect(saved?.patients[0]).toMatchObject({ ownerId: 'o2', name: 'Luna', species: 'Dog', sex: 'Unknown' })
    expect(saved?.audit.map((event) => event.action)).toEqual(['patient.create'])
  })

  it('shows the web guard messages for a blank patient name and an incomplete Owner, and cancels', async () => {
    const { persistence, screen, onRegistered, onCancel } = await renderRegister(seededState())

    await fireEvent.press(screen.getByTestId('register-submit'))
    expect(screen.getByTestId('register-error').props.children).toBe('Give the patient a name.')

    await fireEvent.changeText(screen.getByTestId('register-patient-name'), 'Milo')
    await fireEvent.press(screen.getByTestId('register-submit'))
    expect(screen.getByTestId('register-error').props.children).toBe('An owner needs at least a name and a phone number.')
    expect(onRegistered).not.toHaveBeenCalled()
    expect(persistence.snapshot()?.patients).toHaveLength(0)
    expect(persistence.snapshot()?.owners).toHaveLength(0)

    await fireEvent.press(screen.getByTestId('register-cancel'))
    expect(onCancel).toHaveBeenCalledTimes(1)
  })
})
