import { fireEvent, render } from '@testing-library/react-native'
import { newVisit, type Patient, type Visit } from '@groundwork/clinic-core'
import { activateLocale } from '../../../lib/i18n'
import { VisitView } from '../visit-view'

const patientFixture = (): Patient => ({
  id: 'p1',
  ownerId: 'o1',
  mrn: 'PT-2026-0001',
  name: 'Milo',
  species: 'Dog',
  breed: 'Golden Retriever',
  sex: 'Male',
  birthDate: '2024-01-01',
  allergies: [],
  medicalAlerts: [],
  version: 1,
})

const populatedVisit = (): Visit => ({
  ...newVisit('v1', 'p1', '2026-02-01T09:00:00Z'),
  cc: 'Itchy ears',
  hx: 'Scratching since Monday',
  pe: { weightKg: '4.2', tempC: '38.5', heartRate: '120', respRate: '24', notes: 'Slight redness in both ears' },
  assessment: { notes: 'Both ears affected', diagnoses: [{ id: 'd1', description: 'Otitis externa', status: 'confirmed' }] },
  tx: { items: [{ id: 't1', description: 'Ear cleaning' }] },
  rx: { items: [{ id: 'r1', medication: 'Otifree', dose: '2 drops', route: 'both ears', frequency: 'twice daily', duration: '7 days' }] },
  plan: { text: 'Recheck in a week', followUpDate: '2027-01-15' },
})

const SECTIONS = ['CC — Chief complaint', 'Hx — History', 'PE — Physical examination', 'Assessment', 'TX — Treatment', 'RX — Prescription', 'Plan']

describe('VisitView (R5 read-only scaffold + encounter edits, #82)', () => {
  afterEach(() => {
    activateLocale('en')
  })

  it('shows all seven sections with their recorded content', async () => {
    const { getByText } = await render(<VisitView visit={populatedVisit()} />)
    for (const title of SECTIONS) {
      expect(getByText(title)).toBeTruthy()
    }
    expect(getByText('Itchy ears')).toBeTruthy()
    expect(getByText('Scratching since Monday')).toBeTruthy()
    expect(getByText(/4\.2 kg/)).toBeTruthy()
    expect(getByText(/38\.5 °C/)).toBeTruthy()
    expect(getByText(/HR 120/)).toBeTruthy()
    expect(getByText(/RR 24/)).toBeTruthy()
    expect(getByText(/Slight redness in both ears/)).toBeTruthy()
    expect(getByText(/Otitis externa/)).toBeTruthy()
    expect(getByText(/Both ears affected/)).toBeTruthy()
    expect(getByText('Ear cleaning')).toBeTruthy()
    expect(getByText(/Otifree/)).toBeTruthy()
    expect(getByText(/2 drops/)).toBeTruthy()
    expect(getByText(/Recheck in a week/)).toBeTruthy()
    expect(getByText(/Follow-up: 15 Jan 2027/)).toBeTruthy()
  })

  it('is read-only: no editable inputs, and back calls onBack', async () => {
    const onBack = jest.fn()
    const { getByTestId, toJSON } = await render(<VisitView visit={populatedVisit()} onBack={onBack} />)
    const hostTypes: string[] = []
    const collect = (node: unknown): void => {
      if (node === null || typeof node !== 'object') return
      if (Array.isArray(node)) {
        node.forEach(collect)
        return
      }
      const record = node as { type?: string; children?: unknown[] }
      if (record.type) hostTypes.push(record.type)
      record.children?.forEach(collect)
    }
    collect(toJSON())
    expect(hostTypes).not.toContain('TextInput')
    await fireEvent.press(getByTestId('visit-back'))
    expect(onBack).toHaveBeenCalledTimes(1)
  })

  it('still renders every section heading (with —) for a blank Visit', async () => {
    const { getAllByText, getByText } = await render(<VisitView visit={newVisit('v-blank', 'p1', '2026-02-01T09:00:00Z')} />)
    for (const title of SECTIONS) {
      expect(getByText(title)).toBeTruthy()
    }
    expect(getAllByText('—')).toHaveLength(7)
  })

  it('shows not-found when the Visit is missing', async () => {
    const { getByText } = await render(<VisitView visit={undefined} />)
    expect(getByText('Visit not found')).toBeTruthy()
  })

  it('with onPatch: CC, Hx and Plan patch the Visit; PE/Assessment/TX/RX stay read-only', async () => {
    const onPatch = jest.fn()
    const { getByTestId, getByText, queryByTestId } = await render(<VisitView visit={populatedVisit()} patient={patientFixture()} onPatch={onPatch} />)
    expect(getByTestId('visit-patient-name').props.children).toBe('Milo')
    expect(getByTestId('encounter-cc').props.value).toBe('Itchy ears')
    expect(getByTestId('encounter-hx').props.value).toBe('Scratching since Monday')
    expect(getByTestId('encounter-plan').props.value).toBe('Recheck in a week')
    expect(getByTestId('encounter-follow-up-date').props.value).toBe('2027-01-15')
    // W9 sections render their recorded content as text, with no editors.
    expect(getByText(/Otitis externa/)).toBeTruthy()
    expect(getByText(/Ear cleaning/)).toBeTruthy()
    expect(queryByTestId('encounter-pe')).toBeNull()

    await fireEvent.changeText(getByTestId('encounter-cc'), 'Sneezing')
    expect(onPatch).toHaveBeenCalledWith({ cc: 'Sneezing' })
    await fireEvent.changeText(getByTestId('encounter-hx'), 'Since yesterday')
    expect(onPatch).toHaveBeenCalledWith({ hx: 'Since yesterday' })
    await fireEvent.changeText(getByTestId('encounter-plan'), 'Recheck in 3 days')
    expect(onPatch).toHaveBeenCalledWith({ plan: { text: 'Recheck in 3 days', followUpDate: '2027-01-15' } })
    await fireEvent.changeText(getByTestId('encounter-follow-up-date'), '2027-01-22')
    expect(onPatch).toHaveBeenCalledWith({ plan: { text: 'Recheck in a week', followUpDate: '2027-01-22' } })
  })

  it('with onPatch: an invalid follow-up date is flagged and never patches; clearing removes it', async () => {
    const onPatch = jest.fn()
    const { getByTestId, queryByTestId } = await render(<VisitView visit={populatedVisit()} onPatch={onPatch} />)
    await fireEvent.changeText(getByTestId('encounter-follow-up-date'), '2027-02-30')
    expect(getByTestId('encounter-follow-up-error')).toBeTruthy()
    expect(onPatch).not.toHaveBeenCalledWith(expect.objectContaining({ plan: expect.objectContaining({ followUpDate: '2027-02-30' }) }))
    await fireEvent.changeText(getByTestId('encounter-follow-up-date'), '')
    expect(onPatch).toHaveBeenCalledWith({ plan: { text: 'Recheck in a week', followUpDate: undefined } })
    expect(queryByTestId('encounter-follow-up-error')).toBeNull()
  })

  it('with onPatch: started badges follow section content (desktop Section parity)', async () => {
    const { getByTestId, queryByTestId } = await render(<VisitView visit={populatedVisit()} onPatch={jest.fn()} />)
    for (const id of ['cc', 'hx', 'pe', 'assessment', 'tx', 'rx', 'plan']) {
      expect(getByTestId(`visit-section-started-${id}`)).toBeTruthy()
    }
    const blank = await render(<VisitView visit={newVisit('v-blank', 'p1', '2026-02-01T09:00:00Z')} onPatch={jest.fn()} />)
    expect(blank.queryByTestId('visit-section-started-cc')).toBeNull()
    expect(blank.queryByTestId('visit-section-started-plan')).toBeNull()
    expect(queryByTestId('visit-section-started-cc')).toBeTruthy()
  })

  it('renders section labels in Thai', async () => {
    activateLocale('th')
    const { getByText } = await render(<VisitView visit={populatedVisit()} />)
    expect(getByText('CC — อาการหลัก')).toBeTruthy()
    expect(getByText('PE — การตรวจร่างกาย')).toBeTruthy()
    expect(getByText('แผนการรักษา')).toBeTruthy()
  })
})
