import { fireEvent, render, waitFor } from '@testing-library/react-native'
import { Text } from 'react-native'
import { createEmptyClinicState, type ClinicState, type PersistencePort } from '@groundwork/clinic-core'
import { EditPatient } from '../edit-patient'
import { PatientProfile } from '../patient-profile'
import { createMemoryPersistence, createMemoryTokenStore, memoryReducerPorts } from '../../../platform/memory'
import { MobileStoreProvider, useMobileStore, type MobileStoreDeps } from '../../../store/mobile-store'

const StoreProbe = () => {
  const { hydrated, store } = useMobileStore()
  return <Text testID="store-probe">{`${hydrated}:${store.data.patients.length}`}</Text>
}

const MILO_CHIP = '900123000111222'

const seededState = (): ClinicState => ({
  ...createEmptyClinicState(() => 'clinic-1'),
  clinic: { id: 'clinic-1', name: 'Test Clinic', timezone: 'Asia/Bangkok', currency: 'THB', setupComplete: true },
  owners: [{ id: 'o1', name: 'Ann Lee', phone: '0811111111', email: 'ann@example.com', address: '12 Silom Rd', version: 1 }],
  patients: [
    {
      id: 'p1',
      ownerId: 'o1',
      mrn: 'PT-2026-0001',
      name: 'Milo',
      species: 'Dog',
      breed: 'Labrador',
      sex: 'Male',
      birthDate: '2020-05-01',
      weightKg: '12.5',
      microchip: MILO_CHIP,
      allergies: ['Chicken', 'Dust'],
      medicalAlerts: ['Heart murmur'],
      version: 1,
    },
    {
      id: 'p2',
      ownerId: 'o1',
      mrn: 'PT-2026-0002',
      name: 'Luna',
      species: 'Cat',
      breed: '',
      sex: 'Female',
      birthDate: '2022-08-15',
      microchip: '900123000333444',
      allergies: [],
      medicalAlerts: [],
      version: 1,
    },
  ],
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

const renderEdit = async (patientId = 'p1') => {
  const onSaved = jest.fn()
  const onCancel = jest.fn()
  const persistence = createMemoryPersistence<ClinicState>(seededState())
  const screen = await render(
    <MobileStoreProvider deps={offlineDeps(persistence)}>
      <StoreProbe />
      <EditPatient patientId={patientId} onSaved={onSaved} onCancel={onCancel} />
    </MobileStoreProvider>,
  )
  await waitFor(() => expect(screen.getByTestId('store-probe').props.children).toMatch(/^true:/))
  await waitFor(() => expect(screen.getByTestId('edit-patient-name').props.value).toBeTruthy())
  return { persistence, screen, onSaved, onCancel }
}

describe('EditPatient (mobile Patient + Owner edit)', () => {
  it('prefills Patient and Owner fields, then saves through the reducer with audit entries', async () => {
    const { persistence, screen, onSaved } = await renderEdit('p1')

    expect(screen.getByTestId('edit-patient-name').props.value).toBe('Milo')
    expect(screen.getByTestId('edit-breed').props.value).toBe('Labrador')
    expect(screen.getByTestId('edit-birth-date').props.value).toBe('2020-05-01')
    expect(screen.getByTestId('edit-weight').props.value).toBe('12.5')
    expect(screen.getByTestId('edit-microchip').props.value).toBe(MILO_CHIP)
    expect(screen.getByTestId('edit-allergies').props.value).toBe('Chicken, Dust')
    expect(screen.getByTestId('edit-medical-alerts').props.value).toBe('Heart murmur')
    expect(screen.getByTestId('edit-owner-name').props.value).toBe('Ann Lee')
    expect(screen.getByTestId('edit-owner-phone').props.value).toBe('0811111111')
    expect(screen.getByTestId('edit-owner-email').props.value).toBe('ann@example.com')
    expect(screen.getByTestId('edit-owner-address').props.value).toBe('12 Silom Rd')
    expect(screen.getByTestId('edit-species-Dog').props.accessibilityState.selected).toBe(true)

    await fireEvent.changeText(screen.getByTestId('edit-patient-name'), 'Milo II')
    await fireEvent.changeText(screen.getByTestId('edit-weight'), '13.1')
    await fireEvent.changeText(screen.getByTestId('edit-owner-phone'), '0899999999')
    await fireEvent.changeText(screen.getByTestId('edit-owner-email'), '')
    await fireEvent.press(screen.getByTestId('edit-submit'))

    expect(onSaved).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(persistence.snapshot()?.patients[0].name).toBe('Milo II'))
    const saved = persistence.snapshot()
    expect(saved?.patients[0]).toMatchObject({
      name: 'Milo II',
      weightKg: '13.1',
      microchip: MILO_CHIP,
      version: 2,
    })
    expect(saved?.owners[0]).toMatchObject({ phone: '0899999999', version: 2 })
    expect(saved?.owners[0].email).toBeUndefined()
    expect(saved?.audit.map((event) => event.action)).toEqual(['patient.update', 'owner.update'])
    expect(saved?.audit[0]).toMatchObject({ entityType: 'patient', entityId: 'p1' })
    expect(saved?.audit[1]).toMatchObject({ entityType: 'owner', entityId: 'o1' })

    const onEdit = jest.fn()
    const profile = await render(<PatientProfile data={saved as ClinicState} patientId="p1" onEdit={onEdit} />)
    expect(JSON.stringify(profile.toJSON())).toContain('Milo II')
    expect(JSON.stringify(profile.toJSON())).toContain('0899999999')
    expect(JSON.stringify(profile.toJSON())).toContain('13.1')
    await fireEvent.press(profile.getByTestId('profile-edit'))
    expect(onEdit).toHaveBeenCalledTimes(1)
  })

  it('refuses a microchip owned by another Patient and saves nothing — not even the Owner change', async () => {
    const { persistence, screen, onSaved } = await renderEdit('p2')

    await fireEvent.changeText(screen.getByTestId('edit-patient-name'), 'Luna II')
    await fireEvent.changeText(screen.getByTestId('edit-microchip'), MILO_CHIP)
    await fireEvent.changeText(screen.getByTestId('edit-owner-phone'), '0800000000')
    await fireEvent.press(screen.getByTestId('edit-submit'))

    expect(screen.getByTestId('edit-error').props.children).toBe('A patient with that microchip number already exists.')
    expect(onSaved).not.toHaveBeenCalled()
    const saved = persistence.snapshot()
    expect(saved?.patients[1]).toMatchObject({ name: 'Luna', microchip: '900123000333444', version: 1 })
    expect(saved?.owners[0]).toMatchObject({ phone: '0811111111', version: 1 })
    expect(saved?.audit).toHaveLength(0)
  })

  it('keeps the Patient’s own microchip on save and audits only the Patient when the Owner is untouched', async () => {
    const { persistence, screen, onSaved } = await renderEdit('p1')

    await fireEvent.changeText(screen.getByTestId('edit-patient-name'), 'Milo II')
    await fireEvent.press(screen.getByTestId('edit-submit'))

    expect(onSaved).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(persistence.snapshot()?.patients[0].name).toBe('Milo II'))
    const saved = persistence.snapshot()
    expect(saved?.patients[0]).toMatchObject({ microchip: MILO_CHIP, version: 2 })
    expect(saved?.owners[0].version).toBe(1)
    expect(saved?.audit.map((event) => event.action)).toEqual(['patient.update'])
  })

  it('shows the reducer guard messages inline for a blank Patient name and an incomplete Owner, and cancels', async () => {
    const { persistence, screen, onSaved, onCancel } = await renderEdit('p1')

    await fireEvent.changeText(screen.getByTestId('edit-patient-name'), '  ')
    await fireEvent.press(screen.getByTestId('edit-submit'))
    expect(screen.getByTestId('edit-error').props.children).toBe('Give the patient a name.')

    await fireEvent.changeText(screen.getByTestId('edit-patient-name'), 'Milo')
    await fireEvent.changeText(screen.getByTestId('edit-owner-phone'), '')
    await fireEvent.press(screen.getByTestId('edit-submit'))
    expect(screen.getByTestId('edit-error').props.children).toBe('An owner needs at least a name and a phone number.')
    expect(onSaved).not.toHaveBeenCalled()
    expect(persistence.snapshot()?.patients[0]).toMatchObject({ name: 'Milo', version: 1 })
    expect(persistence.snapshot()?.audit).toHaveLength(0)

    await fireEvent.press(screen.getByTestId('edit-cancel'))
    expect(onCancel).toHaveBeenCalledTimes(1)
  })
})
