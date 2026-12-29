import { describe, expect, it, vi } from 'vitest'
import { apiError, createApiClient, toQueryString } from '../client'

const ok = (body: unknown) =>
  ({
    ok: true,
    status: 200,
    statusText: 'OK',
    json: async () => body,
  }) as unknown as Response

const failure = (status: number, statusText: string, body: unknown) =>
  ({
    ok: false,
    status,
    statusText,
    json: async () => {
      if (body === undefined) throw new SyntaxError('no json')
      return body
    },
  }) as unknown as Response

describe('toQueryString', () => {
  it('maps camelCase keys to snake_case and skips undefined values', () => {
    expect(toQueryString({})).toBe('')
    expect(toQueryString({ includeArchived: true })).toBe('?include_archived=true')
    expect(
      toQueryString({
        checkIn: '2026-12-30',
        checkOut: '2027-01-02',
        excludeBooking: undefined,
        floor: 2,
      }),
    ).toBe('?check_in=2026-12-30&check_out=2027-01-02&floor=2')
  })
})

describe('createApiClient', () => {
  it('builds the URL, query and JSON body for a create call', async () => {
    const fetchMock = vi.fn(async () => ok({ id: 'booking-1' }))
    const client = createApiClient({ baseUrl: 'http://hotel.test', fetch: fetchMock })

    const result = await client.createBooking({
      room_id: 'room-1',
      guest_id: 'guest-1',
      check_in_date: '2026-12-30',
      check_out_date: '2027-01-02',
      adults: 2,
      children: 0,
      notes: '',
    })

    expect(result).toEqual({ id: 'booking-1' })
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('http://hotel.test/v1/bookings')
    expect(init.method).toBe('POST')
    expect((init.headers as Record<string, string>)['content-type']).toBe('application/json')
    expect(JSON.parse(init.body as string)).toMatchObject({ room_id: 'room-1', adults: 2 })
  })

  it('returns the room a manual status change receives', async () => {
    const fetchMock = vi.fn(async () => ok({ id: 'room-1', status: 'cleaning' }))
    const client = createApiClient({ baseUrl: '', fetch: fetchMock })

    await client.setRoomStatus('room-1', { status: 'cleaning' })

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('/v1/rooms/room-1/status')
    expect(JSON.parse(init.body as string)).toEqual({ status: 'cleaning' })
  })

  it('lists available rooms for a date range without the booking being edited', async () => {
    const fetchMock = vi.fn(async () => ok([]))
    const client = createApiClient({ baseUrl: '', fetch: fetchMock })

    await client.listAvailableRooms({
      checkIn: '2026-12-30',
      checkOut: '2027-01-02',
      excludeBooking: 'booking-9',
    })

    const [url] = fetchMock.mock.calls[0] as unknown as [string]
    expect(url).toBe(
      '/v1/rooms/available?check_in=2026-12-30&check_out=2027-01-02&exclude_booking=booking-9',
    )
  })

  it('sends no Content-Type for a body-less action and resolves its URL', async () => {
    const fetchMock = vi.fn(async () => ok({ id: 'booking-1', status: 'checked_in' }))
    const client = createApiClient({ baseUrl: '', fetch: fetchMock })

    await client.checkInBooking('booking-1')
    await client.markBookingNoShow('booking-2')

    const [firstUrl, firstInit] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    const [secondUrl] = fetchMock.mock.calls[1] as unknown as [string]
    expect(firstUrl).toBe('/v1/bookings/booking-1/check-in')
    expect(firstInit.method).toBe('POST')
    expect((firstInit.headers as Record<string, string>)['content-type']).toBeUndefined()
    expect(secondUrl).toBe('/v1/bookings/booking-2/no-show')
  })

  it('encodes a guest search and omits it when blank', async () => {
    const fetchMock = vi.fn(async () => ok([]))
    const client = createApiClient({ baseUrl: '', fetch: fetchMock })

    await client.listGuests('  Som Chai ')
    await client.listGuests('   ')

    const [firstUrl] = fetchMock.mock.calls[0] as unknown as [string]
    const [secondUrl] = fetchMock.mock.calls[1] as unknown as [string]
    expect(firstUrl).toBe('/v1/guests?query=Som%20Chai')
    expect(secondUrl).toBe('/v1/guests')
  })

  it('turns the API error envelope into an ApiError the UI can branch on', async () => {
    const fetchMock = vi.fn(async () =>
      failure(409, 'Conflict', {
        code: 'ROOM_UNAVAILABLE',
        message: 'room unavailable: room 101 already has a booking for these dates',
      }),
    )
    const client = createApiClient({ baseUrl: '', fetch: fetchMock })

    let caught: ReturnType<typeof apiError> | undefined
    try {
      await client.createBooking({
        room_id: 'room-1',
        guest_id: 'guest-1',
        check_in_date: '2026-12-30',
        check_out_date: '2027-01-02',
        adults: 1,
        children: 0,
        notes: '',
      })
    } catch (error) {
      caught = error as ReturnType<typeof apiError>
    }

    expect(caught?.status).toBe(409)
    expect(caught?.code).toBe('ROOM_UNAVAILABLE')
    expect(caught?.message).toContain('room 101')
  })

  it('falls back to HTTP_ERROR when the failure body is not JSON', async () => {
    const fetchMock = vi.fn(async () => failure(502, 'Bad Gateway', undefined))
    const client = createApiClient({ baseUrl: '', fetch: fetchMock })

    await expect(client.getSettings()).rejects.toMatchObject({
      status: 502,
      code: 'HTTP_ERROR',
      message: 'Bad Gateway',
    })
  })
})
