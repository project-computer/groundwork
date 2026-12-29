import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { i18n } from '@lingui/core'
import { messages as enMessages } from '../../../locales/en.mjs'
import {
  addDays,
  formatDate,
  formatMoney,
  initials,
  nightsBetween,
  parseMoney,
  toMajorInput,
} from '../format'

beforeAll(() => {
  i18n.load('en', enMessages)
})

beforeEach(() => {
  i18n.activate('en')
})

describe('money in integer minor units', () => {
  it('parses typed major-unit text into minor units exactly', () => {
    expect(parseMoney('1500')).toBe(150000)
    expect(parseMoney('1,250.50')).toBe(125050)
    expect(parseMoney(' 99.9 ')).toBe(9990)
    expect(parseMoney('0')).toBe(0)
  })

  it('refuses amounts it cannot represent exactly instead of rounding', () => {
    expect(parseMoney('')).toBeNull()
    expect(parseMoney('12.345')).toBeNull()
    expect(parseMoney('-5')).toBeNull()
    expect(parseMoney('abc')).toBeNull()
  })

  it('formats minor units as currency and back to an editable value', () => {
    expect(formatMoney(150050, 'THB')).toContain('1,500.50')
    expect(formatMoney(0, 'USD')).toContain('0.00')
    expect(toMajorInput(150050)).toBe('1500.50')
  })
})

describe('calendar dates', () => {
  it('counts nights between check-in and check-out as whole days', () => {
    expect(nightsBetween('2026-12-30', '2027-01-02')).toBe(3)
    expect(nightsBetween('2026-12-30', '2026-12-30')).toBe(0)
    expect(nightsBetween('2026-12-30', '2026-12-29')).toBe(-1)
    expect(nightsBetween('not-a-date', '2026-12-30')).toBe(0)
  })

  it('adds days across month and year boundaries', () => {
    expect(addDays('2026-12-30', 1)).toBe('2026-12-31')
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28')
  })

  it('formats a calendar date without timezone shifts', () => {
    expect(formatDate('2026-12-30')).toContain('2026')
    expect(formatDate('2026-12-30')).toContain('30')
    expect(formatDate('2027-01-01')).toContain('Jan')
    expect(formatDate('garbage')).toBe('garbage')
  })
})

describe('initials', () => {
  it('takes first and last word initials and survives blanks', () => {
    expect(initials('Baan Sukhumvit')).toBe('BS')
    expect(initials('Hotel')).toBe('H')
    expect(initials('  ')).toBe('?')
  })
})
