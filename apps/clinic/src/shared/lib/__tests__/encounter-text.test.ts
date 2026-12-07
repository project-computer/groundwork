import { describe, expect, it } from 'vitest'
import { applyEncounterText, serializeEncounterText } from '@/shared/lib/encounter-text'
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
})
