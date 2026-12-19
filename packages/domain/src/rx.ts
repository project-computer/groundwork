export const RX_UNITS = ['ml', 'mg', 'g', 'tablet', 'drop'] as const

export type RxUnit = (typeof RX_UNITS)[number]

export type ParsedDose = {
  amount: number
  unit: RxUnit
}

const UNIT_ALIASES: Record<string, RxUnit> = {
  ml: 'ml',
  mls: 'ml',
  cc: 'ml',
  mg: 'mg',
  g: 'g',
  gram: 'g',
  grams: 'g',
  tab: 'tablet',
  tabs: 'tablet',
  tablet: 'tablet',
  tablets: 'tablet',
  drop: 'drop',
  drops: 'drop',
}

/** Parses free-text doses such as `2.5 ml`, `1 tab` or `10mg`. */
export const parseDose = (input: string): ParsedDose | null => {
  const match = input.trim().match(/^(\d+(?:[.,]\d+)?)\s*([a-zA-Z]+)$/)
  if (!match) return null
  const amount = Number((match[1] ?? '').replace(',', '.'))
  const unit = UNIT_ALIASES[(match[2] ?? '').toLowerCase()]
  if (!Number.isFinite(amount) || amount <= 0 || unit === undefined) return null
  return { amount, unit }
}

export const formatDose = ({ amount, unit }: ParsedDose): string =>
  `${amount} ${unit}`

/** Canonical display form, or `null` when the dose cannot be parsed. */
export const normalizeDose = (input: string): string | null => {
  const parsed = parseDose(input)
  return parsed === null ? null : formatDose(parsed)
}
