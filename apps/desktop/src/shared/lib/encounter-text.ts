import type { Visit } from '@/shared/domain/types'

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
    if (current && line.startsWith(' ')) {
      sections.get(current)?.push(line)
      continue
    }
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

const deindented = (lines: string[]): string =>
  lines.map((line, index) => (index > 0 && line.startsWith(' ') ? line.slice(1) : line)).join('\n').trim()

const body = (sections: Map<Header, string[]>, header: Header): string => deindented(sections.get(header) ?? [])

const listLines = (sections: Map<Header, string[]>, header: Header): string[] => {
  const items: string[] = []
  for (const raw of sections.get(header) ?? []) {
    if (raw.startsWith(' ')) {
      const continuation = raw.slice(1)
      if (items.length > 0) {
        items[items.length - 1] += `\n${continuation}`
      } else if (continuation.trim()) {
        items.push(continuation.trim().replace(/^-\s*/, ''))
      }
      continue
    }
    const line = raw.trim()
    if (!line) continue
    const content = line.replace(/^-\s*/, '')
    if (content) items.push(content)
  }
  return items.filter(Boolean)
}

const vitalsValue = (segments: string[], label: string, unit?: string): string => {
  for (const segment of segments) {
    const trimmed = segment.trim()
    const match = new RegExp(`^${label}\\s+(.+)$`).exec(trimmed)
    if (match) {
      const value = match[1].trim()
      return unit && value.endsWith(` ${unit}`) ? value.slice(0, -(unit.length + 1)).trimEnd() : value
    }
    if (trimmed === label) return ''
  }
  return ''
}

const escapeField = (value: string): string => value.replace(/\\/g, '\\\\').replace(/\|/g, '\\|')

const splitEscapedFields = (line: string): string[] => {
  const parts: string[] = []
  let part = ''
  for (let index = 0; index < line.length; index++) {
    const char = line[index]
    if (char === '\\' && index + 1 < line.length) {
      part += line[index + 1]
      index++
    } else if (char === '|') {
      parts.push(part)
      part = ''
    } else {
      part += char
    }
  }
  parts.push(part)
  return parts.map((field) => field.trim())
}

const vitalsLine = (pe: Visit['pe']): string =>
  [
    pe.weightKg && `Wt ${pe.weightKg} kg`,
    pe.tempC && `T ${pe.tempC} °C`,
    pe.heartRate && `HR ${pe.heartRate}`,
    pe.respRate && `RR ${pe.respRate}`,
  ]
    .filter(Boolean)
    .join(' | ')

const scalarBlock = (header: string, value: string): string[] => {
  const [first = '', ...rest] = value.split('\n')
  return [`${header}: ${first}`, ...rest.map((line) => ` ${line}`)]
}

const listBlock = (header: string, items: string[]): string[] => [
  `${header}:`,
  ...items.flatMap((item) => {
    const [first = '', ...rest] = item.split('\n')
    return [`- ${first}`, ...rest.map((line) => ` ${line}`)]
  }),
]

export const serializeEncounterText = (visit: Visit): string =>
  [
    ...scalarBlock('CC', visit.cc),
    ...scalarBlock('Hx', visit.hx),
    `PE vitals: ${vitalsLine(visit.pe)}`,
    ...scalarBlock('PE findings', visit.pe.notes),
    ...scalarBlock('Assessment', visit.assessment.notes),
    ...listBlock(
      'Diagnoses',
      visit.assessment.diagnoses.map((diagnosis) => `${diagnosis.description} (${diagnosis.status})`),
    ),
    ...listBlock(
      'TX',
      visit.tx.items.map((item) => item.description),
    ),
    ...listBlock(
      'RX',
      visit.rx.items.map((row) =>
        [row.medication, row.dose, row.route, row.frequency, row.duration, row.quantity, row.instructions]
          .map((field) => escapeField(field ?? ''))
          .join(' | '),
      ),
    ),
    ...scalarBlock('Plan', visit.plan.text),
    `Follow-up: ${visit.plan.followUpDate ?? ''}`,
  ].join('\n')

export const applyEncounterText = (visit: Visit, text: string): Partial<Visit> => {
  const sections = splitSections(text)
  const patch: Partial<Visit> = {}

  if (sections.has('CC')) patch.cc = body(sections, 'CC')
  if (sections.has('Hx')) patch.hx = body(sections, 'Hx')

  if (sections.has('PE vitals') || sections.has('PE findings')) {
    const segments = body(sections, 'PE vitals').split(/[|\n]/)
    patch.pe = {
      ...visit.pe,
      ...(sections.has('PE vitals')
        ? {
            weightKg: vitalsValue(segments, 'Wt', 'kg'),
            tempC: vitalsValue(segments, 'T', '°C'),
            heartRate: vitalsValue(segments, 'HR'),
            respRate: vitalsValue(segments, 'RR'),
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
        const [medication = '', dose = '', route = '', frequency = '', duration = '', quantity = '', instructions = ''] =
          splitEscapedFields(line)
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
