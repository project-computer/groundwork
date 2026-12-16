import { fireEvent, render } from '@testing-library/react-native'
import { createEmptyClinicState, type ClinicState } from '@groundwork/clinic-core'
import { SyncConflictSheet } from '../sync-conflict-sheet'

/** The shared ancestor both devices edited from, and each side's copy:
 * this device added a Patient, the other device added an Owner. */
const clinic = (): ClinicState => ({
  ...createEmptyClinicState(() => 'clinic-1'),
  clinic: { id: 'clinic-1', name: 'Baan Sathorn Animal Clinic', timezone: 'Asia/Bangkok', currency: 'THB', setupComplete: true },
})

const withCounts = (base: ClinicState, patches: Partial<ClinicState>): ClinicState => ({ ...base, ...patches })

const owner = (id: string, name: string) => ({ id, name, phone: '0810000000', version: 1 })
const patient = (id: string, name: string): ClinicState['patients'][number] => ({
  id,
  ownerId: 'owner-1',
  mrn: 'PT-2026-0001',
  name,
  species: 'Dog',
  breed: '',
  sex: 'Male',
  birthDate: '2021-03-12',
  allergies: [],
  medicalAlerts: [],
  version: 1,
})

const baseDoc = withCounts(clinic(), { owners: [owner('owner-1', 'Nan')], audit: [] })
const localDoc = withCounts(baseDoc, { patients: [patient('patient-1', 'Moo Daeng')] })
const serverDoc = withCounts(baseDoc, { owners: [owner('owner-1', 'Nan'), owner('owner-2', 'Malee')] })

const renderSheet = async (server: ClinicState | null = serverDoc, local: ClinicState = localDoc) => {
  const onResolve = jest.fn()
  const onClose = jest.fn()
  const onTryAgain = jest.fn()
  const screen = await render(
    <SyncConflictSheet visible localDocument={local} serverDocument={server} onClose={onClose} onResolve={onResolve} onTryAgain={onTryAgain} />,
  )
  return { screen, onResolve, onClose, onTryAgain }
}

describe('SyncConflictSheet (W7)', () => {
  it('shows the differing collection counts for both copies', async () => {
    const { screen } = await renderSheet()
    expect(screen.getByText('Sync conflict: another device changed the clinic data')).toBeTruthy()
    expect(screen.getByText('This device has changes the server has not seen. Nothing is merged automatically — choose which copy to keep.')).toBeTruthy()
    // Local +Patient, other +Owner.
    expect(screen.getByText('Patients')).toBeTruthy()
    expect(screen.getByText('This device: 1 · Other device: 0')).toBeTruthy()
    expect(screen.getByText('Owners')).toBeTruthy()
    expect(screen.getByText('This device: 1 · Other device: 2')).toBeTruthy()
  })

  it('"Keep this device\'s version" resolves locally, immediately', async () => {
    const { screen, onResolve } = await renderSheet()
    await fireEvent.press(screen.getByTestId('sync-conflict-keep-mine'))
    expect(onResolve).toHaveBeenCalledTimes(1)
    expect(onResolve).toHaveBeenCalledWith('local')
  })

  it('"Use the other device\'s version" asks for confirmation before dropping local edits', async () => {
    const { screen, onResolve } = await renderSheet()
    await fireEvent.press(screen.getByTestId('sync-conflict-use-theirs'))
    // First tap confirms only.
    expect(onResolve).not.toHaveBeenCalled()
    expect(screen.getByText("Use the other device's version? Changes on this device that have not synced yet will be dropped.")).toBeTruthy()

    // Cancel resolves nothing.
    await fireEvent.press(screen.getByTestId('sync-conflict-cancel-server'))
    expect(onResolve).not.toHaveBeenCalled()
    expect(screen.getByTestId('sync-conflict-keep-mine')).toBeTruthy()

    await fireEvent.press(screen.getByTestId('sync-conflict-use-theirs'))
    await fireEvent.press(screen.getByTestId('sync-conflict-confirm-server'))
    expect(onResolve).toHaveBeenCalledTimes(1)
    expect(onResolve).toHaveBeenCalledWith('server')
  })

  it('explains when both copies hold the same counts but differ in details', async () => {
    const renamed = withCounts(baseDoc, { owners: [owner('owner-1', 'Renamed remotely')] })
    const { screen } = await renderSheet(renamed, baseDoc)
    expect(screen.getByText('Both copies hold the same number of records but differ in their details.')).toBeTruthy()
  })

  it('without the other copy it offers Try again and disables "use theirs"', async () => {
    const { screen, onResolve, onTryAgain } = await renderSheet(null)
    expect(screen.getByText("The other device's copy could not be fetched. Try again to download it before deciding.")).toBeTruthy()
    expect(screen.getByTestId('sync-conflict-use-theirs').props.accessibilityState?.disabled ?? screen.getByTestId('sync-conflict-use-theirs').props.disabled).toBeTruthy()

    await fireEvent.press(screen.getByTestId('sync-conflict-try-again'))
    expect(onTryAgain).toHaveBeenCalledTimes(1)
    expect(onResolve).not.toHaveBeenCalled()
  })

  it('closing the sheet leaves the conflict for the user to revisit', async () => {
    const { screen, onClose } = await renderSheet()
    await fireEvent.press(screen.getByLabelText('Close'))
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
