import { describe, expect, it } from 'vitest'
import { formatDose, normalizeDose, parseDose } from '../rx'

describe('parseDose', () => {
  it('parses amounts with aliases', () => {
    expect(parseDose('2.5 ml')).toEqual({ amount: 2.5, unit: 'ml' })
    expect(parseDose('1 tab')).toEqual({ amount: 1, unit: 'tablet' })
    expect(parseDose('10mg')).toEqual({ amount: 10, unit: 'mg' })
    expect(parseDose('5 cc')).toEqual({ amount: 5, unit: 'ml' })
    expect(parseDose('0,5 g')).toEqual({ amount: 0.5, unit: 'g' })
  })

  it('rejects unparseable or non-positive doses', () => {
    expect(parseDose('as directed')).toBeNull()
    expect(parseDose('0 ml')).toBeNull()
    expect(parseDose('-2 mg')).toBeNull()
    expect(parseDose('2')).toBeNull()
  })
})

describe('normalizeDose', () => {
  it('returns the canonical display form', () => {
    expect(normalizeDose('1 TAB')).toBe('1 tablet')
    expect(normalizeDose('garbage')).toBeNull()
    expect(formatDose({ amount: 2, unit: 'drop' })).toBe('2 drop')
  })
})
