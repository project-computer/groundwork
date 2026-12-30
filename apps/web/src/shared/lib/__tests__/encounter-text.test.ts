import { describe, expect, it } from 'vitest'
import { applyEncounterText, insertEncounterImage, serializeEncounterText } from '@/shared/lib/encounter-text'
import type { Visit } from '@/shared/domain/types'

const seededVisit = (): Visit => ({
  id: 'v-1',
  patientId: 'p-1',
  openedAt: '2026-12-07T09:00:00+07:00',
  cc: 'Vomiting for 2 days',
  hx: 'Off food since yesterday',
  pe: { weightKg: '12.4', tempC: '38.6', heartRate: '92', respRate: '24', notes: 'Alert, hydrated' },
  assessment: {
    notes: 'Gastroenteritis suspected',
    diagnoses: [{ id: 'd-1', description: 'Gastroenteritis', status: 'provisional' }],
  },
  tx: { items: [{ id: 't-1', description: 'Subcutaneous fluids 200 ml' }] },
  rx: {
    items: [
      {
        id: 'rx-1',
        medication: 'Maropitant citrate',
        dose: '1 mg/kg',
        route: 'SC',
        frequency: 'SID',
        duration: '3 days',
        quantity: '3 ml',
        instructions: 'Give with food',
      },
    ],
  },
  plan: { text: 'Recheck in 3 days', followUpDate: '2026-12-10' },
  version: 1,
})

describe('encounter text', () => {
  it('round-trips every structured field', () => {
    const visit = seededVisit()
    const patch = applyEncounterText(visit, serializeEncounterText(visit))

    expect(patch.cc).toBe(visit.cc)
    expect(patch.hx).toBe(visit.hx)
    expect(patch.pe).toEqual(visit.pe)
    expect(patch.assessment?.notes).toBe(visit.assessment.notes)
    expect(patch.assessment?.diagnoses.map(({ description, status }) => ({ description, status }))).toEqual([
      { description: 'Gastroenteritis', status: 'provisional' },
    ])
    expect(patch.tx?.items.map((item) => item.description)).toEqual(['Subcutaneous fluids 200 ml'])
    expect(patch.rx?.items[0]).toMatchObject({
      medication: 'Maropitant citrate',
      dose: '1 mg/kg',
      route: 'SC',
      frequency: 'SID',
      duration: '3 days',
      quantity: '3 ml',
      instructions: 'Give with food',
    })
    expect(patch.plan).toEqual({ text: 'Recheck in 3 days', followUpDate: '2026-12-10' })
  })

  it('patches only the sections present in the text', () => {
    const patch = applyEncounterText(seededVisit(), 'CC: New complaint')
    expect(patch).toEqual({ cc: 'New complaint' })
  })

  it('clears a section that is present but empty', () => {
    expect(applyEncounterText(seededVisit(), 'Hx:').hx).toBe('')
  })

  it('keeps multi-line bodies and starts a new section at the next header', () => {
    const patch = applyEncounterText(seededVisit(), 'Hx: first line\nsecond line\n\nPlan: rest')
    expect(patch.hx).toBe('first line\nsecond line')
    expect(patch.plan?.text).toBe('rest')
  })

  it('accepts list entries with or without a leading dash', () => {
    const patch = applyEncounterText(seededVisit(), 'TX:\n- wound dressing\nIV fluids')
    expect(patch.tx?.items.map((item) => item.description)).toEqual(['wound dressing', 'IV fluids'])
  })

  it('reads the vitals line', () => {
    const patch = applyEncounterText(seededVisit(), 'PE vitals: Wt 13 kg | T 39.1 °C | HR 88 | RR 20')
    expect(patch.pe).toMatchObject({ weightKg: '13', tempC: '39.1', heartRate: '88', respRate: '20', notes: 'Alert, hydrated' })
  })

  it('keeps free-text vitals verbatim on round-trip (suffixes, signs, units)', () => {
    const visit = seededVisit()
    visit.pe = { weightKg: '12.4 (approx)', tempC: '-1.5', heartRate: '92 bpm', respRate: '24/min', notes: 'Alert' }
    const patch = applyEncounterText(visit, serializeEncounterText(visit))
    expect(patch.pe).toEqual(visit.pe)
  })

  it('does not lose the first line of a multi-line CC that contains a "CC:" line', () => {
    const visit = seededVisit()
    visit.cc = 'Fever\nCC: not a header trap'
    const patch = applyEncounterText(visit, serializeEncounterText(visit))
    expect(patch.cc).toBe('Fever\nCC: not a header trap')
    expect(patch.hx).toBe(visit.hx)
  })

  it('keeps a multi-line TX item as one item', () => {
    const visit = seededVisit()
    visit.tx.items = [{ id: 't-1', description: 'Wound dressing\nremoved stitches, cleaned' }]
    const patch = applyEncounterText(visit, serializeEncounterText(visit))
    expect(patch.tx?.items.map((item) => item.description)).toEqual(['Wound dressing\nremoved stitches, cleaned'])
  })

  it('keeps a pipe inside an RX medication from shifting the other fields', () => {
    const visit = seededVisit()
    visit.rx.items = [
      {
        id: 'rx-1',
        medication: 'Maropitant | 1mg/kg',
        dose: '1 mg/kg',
        route: 'SC',
        frequency: 'SID',
        duration: '3 days',
        quantity: '3 ml',
        instructions: 'Give with food',
      },
    ]
    const patch = applyEncounterText(visit, serializeEncounterText(visit))
    expect(patch.rx?.items[0]).toMatchObject({
      medication: 'Maropitant | 1mg/kg',
      dose: '1 mg/kg',
      route: 'SC',
      frequency: 'SID',
      duration: '3 days',
      quantity: '3 ml',
      instructions: 'Give with food',
    })
  })

  it('keeps multi-line scalar sections (Hx, Plan) on round-trip', () => {
    const visit = seededVisit()
    visit.hx = 'Off food since yesterday\nBites treated at home'
    visit.plan.text = 'Recheck in 3 days\nCall if vomiting returns'
    const patch = applyEncounterText(visit, serializeEncounterText(visit))
    expect(patch.hx).toBe(visit.hx)
    expect(patch.plan?.text).toBe('Recheck in 3 days\nCall if vomiting returns')
  })

  it('inserts a pasted image token at the caret inside a free-text section', () => {
    const visit = seededVisit()
    const text = serializeEncounterText(visit)
    const token = '![Pasted image](attachment:att-1)'
    const caret = text.indexOf('Off food') + 8
    const inserted = insertEncounterImage(text, caret, caret, token)
    expect(inserted.text).toContain(`Hx: Off food${token} since yesterday`)
    expect(inserted.caret).toBe(caret + token.length)
    const patch = applyEncounterText(visit, inserted.text)
    expect(patch.hx).toContain(token)
    expect(patch.plan?.followUpDate).toBe('2026-12-10')
  })

  it('routes a paste outside the free-text fields into Plan so it is saved', () => {
    const visit = seededVisit()
    const text = serializeEncounterText(visit)
    const token = '![Pasted image](attachment:att-2)'
    // At the very end the caret sits in Follow-up, which only accepts a date.
    const atEnd = insertEncounterImage(text, text.length, text.length, token)
    const endPatch = applyEncounterText(visit, atEnd.text)
    expect(endPatch.plan?.text).toContain(token)
    expect(endPatch.plan?.text).toContain('Recheck in 3 days')
    expect(endPatch.plan?.followUpDate).toBe('2026-12-10')

    // Inside RX the token would become a drug row; Plan keeps the record clean.
    const rxCaret = text.indexOf('Maropitant') + 3
    const inRx = insertEncounterImage(text, rxCaret, rxCaret, token)
    const rxPatch = applyEncounterText(visit, inRx.text)
    expect(rxPatch.rx?.items[0]?.medication).toBe('Maropitant citrate')
    expect(rxPatch.plan?.text).toContain(token)
  })
})
