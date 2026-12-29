import { describe, expect, it } from 'vitest'
import { buildBookingDraft, type BookingFormValues } from '../booking-form'

const base: BookingFormValues = {
  guestId: 'guest-1',
  roomId: 'room-1',
  checkIn: '2026-12-30',
  checkOut: '2027-01-02',
  adults: '2',
  children: '1',
  rateInput: '1,500.50',
  notes: '  late arrival  ',
}

describe('buildBookingDraft', () => {
  it('turns the form into the request body with money in minor units', () => {
    expect(buildBookingDraft(base)).toEqual({
      draft: {
        guest_id: 'guest-1',
        room_id: 'room-1',
        check_in_date: '2026-12-30',
        check_out_date: '2027-01-02',
        adults: 2,
        children: 1,
        nightly_rate: 150050,
        notes: 'late arrival',
      },
    })
  })

  it('treats a blank children field as zero children', () => {
    const result = buildBookingDraft({ ...base, children: '  ' })
    expect(result.draft?.children).toBe(0)
  })

  it('refuses a stay that does not cover at least one night', () => {
    expect(buildBookingDraft({ ...base, checkOut: base.checkIn })).toEqual({ problem: 'dates' })
    expect(buildBookingDraft({ ...base, checkOut: '2026-12-29' })).toEqual({ problem: 'dates' })
  })

  it('refuses missing guest, missing room, empty party or an unreadable rate', () => {
    expect(buildBookingDraft({ ...base, guestId: '' })).toEqual({ problem: 'guest' })
    expect(buildBookingDraft({ ...base, roomId: '' })).toEqual({ problem: 'room' })
    expect(buildBookingDraft({ ...base, adults: '0', children: '0' })).toEqual({ problem: 'counts' })
    expect(buildBookingDraft({ ...base, adults: 'two' })).toEqual({ problem: 'counts' })
    expect(buildBookingDraft({ ...base, children: '-1' })).toEqual({ problem: 'counts' })
    expect(buildBookingDraft({ ...base, rateInput: '12.345' })).toEqual({ problem: 'rate' })
  })
})
