import { fireEvent, render, waitFor } from '@testing-library/react-native'
import { Text } from 'react-native'
import { createEmptyClinicState, type ClinicState, type Patient } from '@groundwork/clinic-core'
import SettingsScreen from '../(tabs)/settings'
import { createMemoryDocumentPicker, createMemoryPersistence, createMemoryTokenStore, memoryReducerPorts } from '../../src/platform/memory'
import { MobileStoreProvider, useMobileStore, type MobileStoreDeps } from '../../src/store/mobile-store'

const StoreProbe = () => {
  const { hydrated, store } = useMobileStore()
  return <Text testID="store-probe">{`${hydrated}:${store.data.patients.length}:${store.data.visits.length}`}</Text>
}

const patient = (id: string, name: string, mrn: string): Patient => ({
  id,
  ownerId: 'o-1',
  mrn,
  name,
  species: 'Dog',
  breed: '',
  sex: 'Male',
  birthDate: '',
  allergies: [],
  medicalAlerts: [],
  version: 1,
})

const namedClinic = (name: string, extra: Partial<ClinicState> = {}): ClinicState => ({
  ...createEmptyClinicState(() => 'clinic-1'),
  clinic: { id: 'clinic-1', name, timezone: 'Asia/Bangkok', currency: 'THB', setupComplete: true },
  ...extra,
})

const renderSettings = async (initial: ClinicState, picker: ReturnType<typeof createMemoryDocumentPicker>) => {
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
    documentPicker: picker,
  }
  const screen = await render(
    <MobileStoreProvider deps={deps}>
      <StoreProbe />
      <SettingsScreen />
    </MobileStoreProvider>,
  )
  await waitFor(() => expect(screen.getByTestId('store-probe').props.children).toMatch(/^true:/), { timeout: 3000 })
  return { persistence, screen }
}

const picked = (name: string, text: string) => ({ name, bytes: new TextEncoder().encode(text) })

const CSV = [
  'Owner,Phone,Patient,Species,Sex,Birth date,Date,Note,Mystery',
  'Kanya,0810000000,Moo Daeng,Dog,male,2021-03-12,05/01/2026,Check-up,x',
  'Kanya,0810000000,,Dog,male,2021-03-12,05/01/2026,Check-up,x',
  '',
].join('\n')

describe('mobile Settings → Import (CSV + VetCare file with preview)', () => {
  it('previews a CSV, imports nothing before confirm, then reports what landed', async () => {
    const picker = createMemoryDocumentPicker(picked('records.csv', CSV))
    const { persistence, screen } = await renderSettings(namedClinic('Local Clinic'), picker)

    await fireEvent.press(screen.getByTestId('settings-import-pick'))

    await waitFor(() => expect(screen.getByTestId('settings-import-preview')).toBeTruthy(), { timeout: 3000 })
    expect(screen.getByText('records.csv')).toBeTruthy()
    expect(screen.getByText('1 rows ready to import. 1 rows will be skipped.')).toBeTruthy()
    expect(screen.getByText('Columns not used: Mystery')).toBeTruthy()
    expect(screen.getByText('Row 3: No patient name')).toBeTruthy()
    // Preview-then-confirm: nothing has changed yet.
    expect(screen.getByTestId('store-probe').props.children).toBe('true:0:0')
    expect(persistence.snapshot()?.patients).toHaveLength(0)

    await fireEvent.press(screen.getByTestId('settings-import-confirm'))

    await waitFor(() => expect(screen.getByTestId('store-probe').props.children).toBe('true:1:1'), { timeout: 3000 })
    expect(screen.queryByTestId('settings-import-preview')).toBeNull()
    expect(screen.getByTestId('settings-import-report').props.children.join('')).toContain('Imported 1 patients and 1 visits.')
    await waitFor(() => expect(persistence.snapshot()?.patients[0]?.name).toBe('Moo Daeng'), { timeout: 3000 })
    await waitFor(() => expect(persistence.snapshot()?.audit[0]?.action).toBe('clinic.import'), { timeout: 3000 })
  })

  it('canceling the preview imports nothing', async () => {
    const picker = createMemoryDocumentPicker(picked('records.csv', CSV))
    const { persistence, screen } = await renderSettings(namedClinic('Local Clinic'), picker)

    await fireEvent.press(screen.getByTestId('settings-import-pick'))
    await waitFor(() => expect(screen.getByTestId('settings-import-preview')).toBeTruthy(), { timeout: 3000 })
    await fireEvent.press(screen.getByTestId('settings-import-cancel'))

    await waitFor(() => expect(screen.queryByTestId('settings-import-preview')).toBeNull(), { timeout: 3000 })
    expect(screen.getByTestId('store-probe').props.children).toBe('true:0:0')
    expect(persistence.snapshot()?.patients).toHaveLength(0)
    expect(screen.queryByTestId('settings-import-report')).toBeNull()
  })

  it('merges a VetCare file: existing records kept, duplicate MRN renumbered only in the preview count', async () => {
    const year = new Date().getFullYear()
    const mrn = `PT-${year}-0001`
    const local = namedClinic('Local Clinic', {
      owners: [{ id: 'o-1', name: 'Local Owner', phone: '0810000000', version: 1 }],
      patients: [patient('p-local', 'Local', mrn)],
    })
    const incoming: ClinicState = {
      ...createEmptyClinicState(() => 'clinic-other'),
      clinic: { id: 'clinic-other', name: 'Other Clinic', timezone: 'Asia/Bangkok', currency: 'THB', setupComplete: true },
      owners: [{ id: 'o-remote', name: 'Remote Owner', phone: '0820000000', version: 1 }],
      patients: [patient('p-local', 'Remote version', mrn), { ...patient('p-remote', 'Remote', mrn), ownerId: 'o-remote' }],
    }
    const picker = createMemoryDocumentPicker(picked('export.json', JSON.stringify(incoming)))
    const { persistence, screen } = await renderSettings(local, picker)

    await fireEvent.press(screen.getByTestId('settings-import-pick'))

    await waitFor(() => expect(screen.getByTestId('settings-import-preview')).toBeTruthy(), { timeout: 3000 })
    expect(screen.getByText('A clinic file with 2 patients, 0 visits and 0 attachments. Records that already exist here are kept as they are.')).toBeTruthy()
    expect(screen.getByText('1 patients have an MRN that already exists here and will be renumbered to a new MRN.')).toBeTruthy()
    expect(screen.getByTestId('store-probe').props.children).toBe('true:1:0')

    await fireEvent.press(screen.getByTestId('settings-import-confirm'))

    await waitFor(() => expect(screen.getByTestId('store-probe').props.children).toBe('true:2:0'), { timeout: 3000 })
    const report = String(screen.getByTestId('settings-import-report').props.children.join(''))
    expect(report).toContain('Imported 1 patients and 0 visits.')
    expect(report).toContain('1 records were kept as they were.')
    await waitFor(() => expect(persistence.snapshot()?.patients).toHaveLength(2), { timeout: 3000 })
    const saved = persistence.snapshot()
    // The existing record was never overwritten and the clinic identity held.
    expect(saved?.clinic.name).toBe('Local Clinic')
    expect(saved?.patients.find((entry) => entry.id === 'p-local')?.name).toBe('Local')
    expect(saved?.patients.find((entry) => entry.id === 'p-local')?.mrn).toBe(mrn)
    const added = saved?.patients.find((entry) => entry.id === 'p-remote')
    expect(added?.name).toBe('Remote')
    expect(added?.mrn).not.toBe(mrn)
    expect(new Set(saved?.patients.map((entry) => entry.mrn)).size).toBe(2)
  })

  it('shows a plain error for a file that is not valid JSON and imports nothing', async () => {
    const picker = createMemoryDocumentPicker(picked('broken.json', '{not json'))
    const { persistence, screen } = await renderSettings(namedClinic('Local Clinic'), picker)

    await fireEvent.press(screen.getByTestId('settings-import-pick'))

    await waitFor(() => expect(screen.getByTestId('settings-import-error').props.children).toBe('That file is not valid JSON.'), { timeout: 3000 })
    expect(screen.queryByTestId('settings-import-preview')).toBeNull()
    expect(persistence.snapshot()?.patients).toHaveLength(0)
  })
})
