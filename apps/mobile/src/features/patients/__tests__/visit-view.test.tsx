import { useState } from 'react'
import { Share } from 'react-native'
import { fireEvent, render, within } from '@testing-library/react-native'
import { createEmptyClinicState, initialSession, newVisit, parseClinicState, reducer as clinicReducer, type Patient, type Visit } from '@groundwork/clinic-core'
import { activateLocale } from '../../../lib/i18n'
import { VisitView, type VisitPatch } from '../visit-view'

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

  it('with onPatch: CC, Hx and Plan patch the Visit; PE/Assessment/TX/RX render their editors', async () => {
    const onPatch = jest.fn()
    const { getByTestId, getByText } = await render(<VisitView visit={populatedVisit()} patient={patientFixture()} onPatch={onPatch} />)
    expect(getByTestId('visit-patient-name').props.children).toBe('Milo')
    expect(getByTestId('encounter-cc').props.value).toBe('Itchy ears')
    expect(getByTestId('encounter-hx').props.value).toBe('Scratching since Monday')
    expect(getByTestId('encounter-plan').props.value).toBe('Recheck in a week')
    expect(getByTestId('encounter-follow-up-date').props.value).toBe('2027-01-15')
    expect(getByTestId('encounter-pe-weight').props.value).toBe('4.2')
    expect(getByTestId('encounter-pe-notes').props.value).toBe('Slight redness in both ears')
    expect(getByText(/Otitis externa/)).toBeTruthy()
    expect(getByText(/Ear cleaning/)).toBeTruthy()
    expect(getByTestId('encounter-rx-medication-r1').props.value).toBe('Otifree')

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

  it('PE: each vital and the findings patch the whole pe object (desktop Vitals parity)', async () => {
    const onPatch = jest.fn()
    const { getByTestId } = await render(<VisitView visit={populatedVisit()} onPatch={onPatch} />)
    await fireEvent.changeText(getByTestId('encounter-pe-weight'), '4.8')
    expect(onPatch).toHaveBeenLastCalledWith({ pe: { weightKg: '4.8', tempC: '38.5', heartRate: '120', respRate: '24', notes: 'Slight redness in both ears' } })
    await fireEvent.changeText(getByTestId('encounter-pe-temp'), '39.1')
    expect(onPatch).toHaveBeenLastCalledWith({ pe: { weightKg: '4.2', tempC: '39.1', heartRate: '120', respRate: '24', notes: 'Slight redness in both ears' } })
    await fireEvent.changeText(getByTestId('encounter-pe-heart-rate'), '132')
    expect(onPatch).toHaveBeenLastCalledWith({ pe: { weightKg: '4.2', tempC: '38.5', heartRate: '132', respRate: '24', notes: 'Slight redness in both ears' } })
    await fireEvent.changeText(getByTestId('encounter-pe-resp-rate'), '28')
    expect(onPatch).toHaveBeenLastCalledWith({ pe: { weightKg: '4.2', tempC: '38.5', heartRate: '120', respRate: '28', notes: 'Slight redness in both ears' } })
    await fireEvent.changeText(getByTestId('encounter-pe-notes'), 'Ear canals clear')
    expect(onPatch).toHaveBeenLastCalledWith({ pe: { weightKg: '4.2', tempC: '38.5', heartRate: '120', respRate: '24', notes: 'Ear canals clear' } })
  })

  it('Assessment: add (blank ignored), status switch, remove and notes patch the diagnosis list', async () => {
    const onPatch = jest.fn()
    const { getByTestId, getByText } = await render(<VisitView visit={populatedVisit()} onPatch={onPatch} newId={() => 'd-new'} />)
    await fireEvent.press(getByTestId('encounter-add-diagnosis'))
    expect(onPatch).not.toHaveBeenCalled()
    await fireEvent.changeText(getByTestId('encounter-diagnosis-input'), '  Parasitic otitis externa  ')
    await fireEvent.press(getByTestId('encounter-add-diagnosis'))
    expect(onPatch).toHaveBeenLastCalledWith({
      assessment: { notes: 'Both ears affected', diagnoses: [...populatedVisit().assessment.diagnoses, { id: 'd-new', description: 'Parasitic otitis externa', status: 'provisional' }] },
    })
    await fireEvent.press(getByText('provisional'))
    expect(onPatch).toHaveBeenLastCalledWith({
      assessment: { notes: 'Both ears affected', diagnoses: [{ id: 'd1', description: 'Otitis externa', status: 'provisional' }] },
    })
    await fireEvent.press(getByTestId('encounter-diagnosis-remove-d1'))
    expect(onPatch).toHaveBeenLastCalledWith({ assessment: { notes: 'Both ears affected', diagnoses: [] } })
    await fireEvent.changeText(getByTestId('encounter-assessment-notes'), 'Left ear worse')
    expect(onPatch).toHaveBeenLastCalledWith({ assessment: { notes: 'Left ear worse', diagnoses: populatedVisit().assessment.diagnoses } })
  })

  it('TX: add (blank ignored) and remove patch the items list', async () => {
    const onPatch = jest.fn()
    const { getByTestId } = await render(<VisitView visit={populatedVisit()} onPatch={onPatch} newId={() => 't-new'} />)
    await fireEvent.press(getByTestId('encounter-add-tx'))
    expect(onPatch).not.toHaveBeenCalled()
    await fireEvent.changeText(getByTestId('encounter-tx-input'), 'Wound dressing')
    await fireEvent.press(getByTestId('encounter-add-tx'))
    expect(onPatch).toHaveBeenLastCalledWith({ tx: { items: [...populatedVisit().tx.items, { id: 't-new', description: 'Wound dressing' }] } })
    await fireEvent.press(getByTestId('encounter-tx-remove-t1'))
    expect(onPatch).toHaveBeenLastCalledWith({ tx: { items: [] } })
  })

  it('RX: add appends a blank row, each field patches its row, remove drops it', async () => {
    const onPatch = jest.fn()
    const { getByTestId } = await render(<VisitView visit={populatedVisit()} onPatch={onPatch} newId={() => 'r-new'} />)
    await fireEvent.press(getByTestId('encounter-add-rx'))
    expect(onPatch).toHaveBeenLastCalledWith({
      rx: { items: [...populatedVisit().rx.items, { id: 'r-new', medication: '', dose: '', route: '', frequency: '', duration: '' }] },
    })
    await fireEvent.changeText(getByTestId('encounter-rx-dose-r1'), '3 drops')
    expect(onPatch).toHaveBeenLastCalledWith({ rx: { items: [{ ...populatedVisit().rx.items[0], dose: '3 drops' }] } })
    await fireEvent.changeText(getByTestId('encounter-rx-frequency-r1'), 'once daily')
    expect(onPatch).toHaveBeenLastCalledWith({ rx: { items: [{ ...populatedVisit().rx.items[0], frequency: 'once daily' }] } })
    await fireEvent.press(getByTestId('encounter-rx-remove-r1'))
    expect(onPatch).toHaveBeenLastCalledWith({ rx: { items: [] } })
  })

  it('RX on a blank Visit: the empty hint shows and Add medication starts the first row', async () => {
    const onPatch = jest.fn()
    const { getByTestId, getByText } = await render(<VisitView visit={newVisit('v-blank', 'p1', '2026-02-01T09:00:00Z')} onPatch={onPatch} newId={() => 'r-first'} />)
    expect(getByText('No medication prescribed yet.')).toBeTruthy()
    await fireEvent.press(getByTestId('encounter-add-rx'))
    expect(onPatch).toHaveBeenCalledWith({ rx: { items: [{ id: 'r-first', medication: '', dose: '', route: '', frequency: '', duration: '' }] } })
  })

  it('guard round-trip: section patches applied through the reducer pass parseClinicState unchanged', async () => {
    const patches: VisitPatch[] = []
    let sequence = 0
    const StatefulVisit = () => {
      const [visit, setVisit] = useState<Visit>(populatedVisit)
      return (
        <VisitView
          visit={visit}
          onPatch={(patch) => {
            patches.push(patch)
            setVisit((current) => ({ ...current, ...patch }))
          }}
          newId={() => `row-${++sequence}`}
        />
      )
    }
    const { getByTestId } = await render(<StatefulVisit />)
    await fireEvent.changeText(getByTestId('encounter-pe-weight'), '5.1')
    await fireEvent.changeText(getByTestId('encounter-pe-notes'), 'Both ears still red')
    await fireEvent.changeText(getByTestId('encounter-diagnosis-input'), 'Parasitic otitis externa')
    await fireEvent.press(getByTestId('encounter-add-diagnosis'))
    await fireEvent.changeText(getByTestId('encounter-assessment-notes'), 'Review in a week')
    await fireEvent.changeText(getByTestId('encounter-tx-input'), 'Ear cleaning, repeat')
    await fireEvent.press(getByTestId('encounter-add-tx'))
    await fireEvent.press(getByTestId('encounter-add-rx'))
    await fireEvent.changeText(getByTestId('encounter-rx-medication-r1'), 'Otifree drops')

    const data = { ...createEmptyClinicState(), patients: [patientFixture()], visits: [populatedVisit()] }
    const applied = patches.reduce((store, patch) => clinicReducer(store, { type: 'visitPatch', visitId: 'v1', patch }), { data, session: initialSession })
    const parsed = parseClinicState(JSON.parse(JSON.stringify(applied.data)))
    expect(parsed).not.toBeNull()
    expect(parsed?.visits[0]).toEqual(applied.data.visits[0])
    const visit = parsed?.visits[0] as Visit
    expect(visit.pe).toEqual({ weightKg: '5.1', tempC: '38.5', heartRate: '120', respRate: '24', notes: 'Both ears still red' })
    expect(visit.assessment.diagnoses).toEqual([
      { id: 'd1', description: 'Otitis externa', status: 'confirmed' },
      { id: 'row-1', description: 'Parasitic otitis externa', status: 'provisional' },
    ])
    expect(visit.assessment.notes).toBe('Review in a week')
    expect(visit.tx.items).toEqual([
      { id: 't1', description: 'Ear cleaning' },
      { id: 'row-2', description: 'Ear cleaning, repeat' },
    ])
    expect(visit.rx.items[0]?.medication).toBe('Otifree drops')
    expect(visit.rx.items[1]).toEqual({ id: 'row-3', medication: '', dose: '', route: '', frequency: '', duration: '' })
  })

  it('review summary mirrors the web review dialog and shares it as text', async () => {
    const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: Share.sharedAction, activityType: undefined })
    const { getByTestId, queryByTestId } = await render(<VisitView visit={populatedVisit()} patient={patientFixture()} onPatch={jest.fn()} attachmentCount={2} />)
    expect(queryByTestId('review-summary')).toBeNull()
    await fireEvent.press(getByTestId('visit-review'))
    const summary = within(getByTestId('review-summary'))
    expect(summary.getByText('CC — Chief complaint')).toBeTruthy()
    expect(summary.getByText('Itchy ears')).toBeTruthy()
    expect(summary.getByText('Otitis externa — Both ears affected')).toBeTruthy()
    expect(summary.getByText('Otifree 2 drops both ears twice daily 7 days')).toBeTruthy()
    expect(summary.getByText(/Recheck in a week/)).toBeTruthy()
    expect(summary.getByText('2')).toBeTruthy()

    await fireEvent.press(getByTestId('review-share'))
    const message = share.mock.calls[0]?.[0].message as string
    expect(message).toContain('Milo · PT-2026-0001 · Dog')
    expect(message).toContain('CC — Chief complaint: Itchy ears')
    expect(message).toContain('RX — Prescription: Otifree 2 drops both ears twice daily 7 days')
    expect(message).toContain('Photos & documents: 2')
    share.mockRestore()
  })

  it('discard only runs after the confirmation sheet', async () => {
    const onDiscard = jest.fn()
    const { getByTestId, queryByTestId } = await render(<VisitView visit={populatedVisit()} onPatch={jest.fn()} onDiscard={onDiscard} />)
    expect(queryByTestId('visit-discard-confirm')).toBeNull()
    await fireEvent.press(getByTestId('visit-discard'))
    expect(onDiscard).not.toHaveBeenCalled()
    await fireEvent.press(getByTestId('visit-discard-cancel'))
    expect(onDiscard).not.toHaveBeenCalled()
    await fireEvent.press(getByTestId('visit-discard'))
    await fireEvent.press(getByTestId('visit-discard-confirm'))
    expect(onDiscard).toHaveBeenCalledTimes(1)
  })

  it('renders section labels in Thai', async () => {
    activateLocale('th')
    const { getByText } = await render(<VisitView visit={populatedVisit()} />)
    expect(getByText('CC — อาการหลัก')).toBeTruthy()
    expect(getByText('PE — การตรวจร่างกาย')).toBeTruthy()
    expect(getByText('แผนการรักษา')).toBeTruthy()
  })
})
