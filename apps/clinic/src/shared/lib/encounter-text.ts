import type { Visit } from '@/shared/domain/types'

/**
 * The "one box" note: the whole visit as plain text, so a clinician can type
 * the encounter like a document. Every structured value the record carries
 * has a line of its own, and parsing only touches the fields whose section is
 * present — deleting a header leaves that field as it was.
 *
 * Format (one block per section, in this order):
 *
 *   CC: …
 *   Hx: …
 *   PE vitals: Wt 12.4 kg | T 38.6 °C | HR 92 | RR 24
 *   PE findings: …
 *   Assessment: …
 *   Diagnoses:
 *   - Gastroenteritis (provisional)
 *   TX:
 *   - Subcutaneous fluids 200 ml
 *   RX:
 *   - Maropitant citrate | 1 mg/kg | SC | SID | 3 days | 3 ml | with food
 *   Plan: …
 *   Follow-up: 2026-12-07
 */

const HEADERS = [
  'CC',
  'Hx',
  'PE vitals',
  'PE findings',
  'Assessment',
  'Diagnoses',
  'TX',
  'RX',
  'Plan',
  'Follow-up',
] as const

type Header = (typeof HEADERS)[number]

const HEADER_RE = new RegExp(`^(${HEADERS.map((header) => header.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')}):\\s?(.*)$`)

const splitSections = (text: string): Map<Header, string[]> => {
  const sections = new Map<Header, string[]>()
  let current: Header | null = null
  for (const line of text.split('\n')) {
    const match = HEADER_RE.exec(line)
    if (match) {
      current = match[1] as Header
      sections.set(current, match[2] ? [match[2]] : [])
    } else if (current) {
      sections.get(current)?.push(line)
    }
  }
  return sections
}

const body = (sections: Map<Header, string[]>, header: Header): string => (sections.get(header) ?? []).join('\n').trim()

const listLines = (sections: Map<Header, string[]>, header: Header): string[] =>
  (sections.get(header) ?? [])
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => line.replace(/^-\s*/, ''))
    .filter(Boolean)

const numberIn = (line: string, label: string): string => new RegExp(`${label}\\s+([\\d.]+)`).exec(line)?.[1] ?? ''

const vitalsLine = (pe: Visit['pe']): string =>
  [
    pe.weightKg && `Wt ${pe.weightKg} kg`,
    pe.tempC && `T ${pe.tempC} °C`,
    pe.heartRate && `HR ${pe.heartRate}`,
    pe.respRate && `RR ${pe.respRate}`,
  ]
    .filter(Boolean)
    .join(' | ')

export const serializeEncounterText = (visit: Visit): string =>
  [
    `CC: ${visit.cc}`,
    `Hx: ${visit.hx}`,
    `PE vitals: ${vitalsLine(visit.pe)}`,
    `PE findings: ${visit.pe.notes}`,
    `Assessment: ${visit.assessment.notes}`,
    'Diagnoses:',
    ...visit.assessment.diagnoses.map((diagnosis) => `- ${diagnosis.description} (${diagnosis.status})`),
    'TX:',
    ...visit.tx.items.map((item) => `- ${item.description}`),
    'RX:',
    ...visit.rx.items.map((row) =>
      `- ${[row.medication, row.dose, row.route, row.frequency, row.duration, row.quantity, row.instructions].join(' | ')}`,
    ),
    `Plan: ${visit.plan.text}`,
    `Follow-up: ${visit.plan.followUpDate ?? ''}`,
  ].join('\n')

export const applyEncounterText = (visit: Visit, text: string): Partial<Visit> => {
  const sections = splitSections(text)
  const patch: Partial<Visit> = {}

  if (sections.has('CC')) patch.cc = body(sections, 'CC')
  if (sections.has('Hx')) patch.hx = body(sections, 'Hx')

  if (sections.has('PE vitals') || sections.has('PE findings')) {
    const vitals = body(sections, 'PE vitals')
    patch.pe = {
      ...visit.pe,
      ...(sections.has('PE vitals')
        ? {
            weightKg: numberIn(vitals, 'Wt'),
            tempC: numberIn(vitals, 'T'),
            heartRate: numberIn(vitals, 'HR'),
            respRate: numberIn(vitals, 'RR'),
          }
        : {}),
      ...(sections.has('PE findings') ? { notes: body(sections, 'PE findings') } : {}),
    }
  }

  if (sections.has('Assessment')) patch.assessment = { ...visit.assessment, notes: body(sections, 'Assessment') }
  if (sections.has('Diagnoses')) {
    patch.assessment = {
      ...(patch.assessment ?? visit.assessment),
      diagnoses: listLines(sections, 'Diagnoses').map((line) => {
        const match = /^(.*?)\s*\((provisional|confirmed)\)$/.exec(line)
        return {
          id: crypto.randomUUID(),
          description: (match?.[1] ?? line).trim(),
          status: (match?.[2] as 'provisional' | 'confirmed' | undefined) ?? 'provisional',
        }
      }),
    }
  }

  if (sections.has('TX')) {
    patch.tx = { items: listLines(sections, 'TX').map((description) => ({ id: crypto.randomUUID(), description })) }
  }

  if (sections.has('RX')) {
    patch.rx = {
      items: listLines(sections, 'RX').map((line) => {
        const [medication = '', dose = '', route = '', frequency = '', duration = '', quantity = '', instructions = ''] = line
          .split('|')
          .map((part) => part.trim())
        return { id: crypto.randomUUID(), medication, dose, route, frequency, duration, quantity, instructions }
      }),
    }
  }

  if (sections.has('Plan')) patch.plan = { ...visit.plan, text: body(sections, 'Plan') }
  if (sections.has('Follow-up')) {
    const date = body(sections, 'Follow-up')
    patch.plan = { ...(patch.plan ?? visit.plan), followUpDate: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : undefined }
  }

  return patch
}
