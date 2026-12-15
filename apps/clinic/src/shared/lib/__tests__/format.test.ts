import { describe, expect, it } from 'vitest'
import { compareTime, formatAge, formatBytes, formatClinicDate, formatClinicTime, formatMrn, statusLabel, statusTone, todayKey } from '../format'

describe('formatMrn', () => {
  it('pads the sequence to four digits for the given year', () => {
    expect(formatMrn(42, 2026)).toBe('PT-2026-0042')
    expect(formatMrn(7)).toBe(`PT-${new Date().getFullYear()}-0007`)
  })
})

describe('formatAge', () => {
  it('renders months under a year and years above', () => {
    expect(formatAge('2026-07-01', new Date('2026-12-07T12:00:00'))).toMatch(/mo/)
    expect(formatAge('2021-03-12', new Date('2026-12-07T12:00:00'))).toMatch(/^5 y/)
    expect(formatAge('2021-12-07', new Date('2026-12-07T12:00:00'))).toBe('5 y')
  })

  it('returns empty for a missing or invalid birth date', () => {
    expect(formatAge('', new Date('2026-12-07T12:00:00'))).toBe('')
    expect(formatAge('not-a-date', new Date('2026-12-07T12:00:00'))).toBe('')
  })
})

describe('compareTime', () => {
  it('orders ISO timestamps numerically, not lexically', () => {
    // 09:42+07:00 (= 02:42Z) is earlier than 08:56Z even though the string sorts after.
    expect(compareTime('2026-12-07T09:42:00+07:00', '2026-12-07T08:56:00Z')).toBeLessThan(0)
    expect(compareTime('2026-12-07T08:00:00Z', '2026-12-07T09:00:00Z')).toBeLessThan(0)
  })
})

describe('todayKey', () => {
  it('pads month and day', () => {
    expect(todayKey(new Date('2026-03-07T10:00:00'))).toBe('2026-03-07')
  })
})

describe('statusLabel / statusTone', () => {
  it('maps appointment statuses', () => {
    expect(statusTone('completed')).toBe('ok')
    expect(statusTone('booked')).toBe('info')
    expect(statusTone('cancelled')).toBe('bad')
    expect(statusTone('checked_in')).toBe('warn')
    expect(statusTone('in_consult')).toBe('warn')
    // The source locale resolves to the English source text (test setup
    // activates `en` without compiled catalogs).
    expect(statusLabel('checked_in')).toBe('checked in')
    expect(statusLabel('no_show')).toBe('no show')
    expect(statusLabel('mystery')).toBe('mystery')
  })
})

describe('formatClinicTime / formatClinicDate', () => {
  it('shows the wall time/date as written in a clinic-offset timestamp, in any device timezone', () => {
    // 10:00 at +07:00 is 03:00Z — the rendered label must stay 10:00 (CI runs in UTC).
    expect(formatClinicTime('2026-12-07T10:00:00+07:00')).toBe('10:00')
    expect(formatClinicTime('2026-12-07T09:05:00+07:00')).toBe('09:05')
    expect(formatClinicDate('2026-12-07T10:00:00+07:00')).toBe('7 Dec 2026')
    expect(formatClinicDate('2026-01-01T00:30:00+07:00')).toBe('1 Jan 2026')
  })
})

describe('formatBytes', () => {
  it('switches to MB past a mebibyte', () => {
    expect(formatBytes(512)).toBe('1 KB')
    expect(formatBytes(2048)).toBe('2 KB')
    expect(formatBytes(1_500_000)).toBe('1.4 MB')
  })
})
