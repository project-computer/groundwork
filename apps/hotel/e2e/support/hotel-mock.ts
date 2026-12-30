import type { Page, Route } from '@playwright/test'

/**
 * In-memory hotel API used by the browser scene tests: every /v1 call is
 * answered from a deterministic fixture, and the common mutations update the
 * same state so flows (create booking, check in/out, room status) behave like
 * the real API without needing PostgreSQL or Rust during UI tests.
 */

export const dayKey = (offsetDays = 0): string => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(Date.now() + offsetDays * 86_400_000))
  const pick = (type: string) => parts.find((part) => part.type === type)?.value ?? ''
  return `${pick('year')}-${pick('month')}-${pick('day')}`
}

const nightsBetween = (checkIn: string, checkOut: string): number =>
  Math.round((Date.parse(`${checkOut}T00:00:00Z`) - Date.parse(`${checkIn}T00:00:00Z`)) / 86_400_000)

const iso = (offsetMinutes = 0) => new Date(Date.now() + offsetMinutes * 60_000).toISOString().replace(/\.\d{3}Z$/, 'Z')

export const hotelFixture = () => {
  const today = dayKey(0)
  const plus = (days: number) => dayKey(days)
  const settings = {
    name: 'Sathorn Grand Hotel',
    address: '88 Sathorn Road, Bangkok',
    phone: '02-123-4567',
    email: 'stay@sathorngrand.example',
    currency: 'THB',
    check_in_time: '14:00',
    check_out_time: '12:00',
    updated_at: '2026-12-01T03:00:00Z',
  }
  const roomTypes = [
    {
      id: 'rt-1',
      name: 'Deluxe Double',
      description: 'Garden wing, king bed',
      capacity: 2,
      base_rate: 150_000,
      amenities: ['Wi-Fi', 'Air conditioning', 'Breakfast'],
      archived_at: null,
      created_at: '2026-11-01T03:00:00Z',
      updated_at: '2026-11-01T03:00:00Z',
    },
    {
      id: 'rt-2',
      name: 'Standard Twin',
      description: 'Family wing, two twin beds',
      capacity: 2,
      base_rate: 120_000,
      amenities: ['Wi-Fi', 'Air conditioning'],
      archived_at: null,
      created_at: '2026-11-01T03:00:00Z',
      updated_at: '2026-11-01T03:00:00Z',
    },
    {
      id: 'rt-3',
      name: 'Garden Suite',
      description: 'Corner suite with balcony',
      capacity: 3,
      base_rate: 240_000,
      amenities: ['Wi-Fi', 'Air conditioning', 'Breakfast', 'Bathtub'],
      archived_at: '2026-11-20T03:00:00Z',
      created_at: '2026-11-01T03:00:00Z',
      updated_at: '2026-11-20T03:00:00Z',
    },
  ]
  const rooms = [
    {
      id: 'r-101',
      room_type_id: 'rt-1',
      room_type_name: 'Deluxe Double',
      room_type_capacity: 2,
      base_rate: 150_000,
      number: '101',
      floor: 1,
      status: 'occupied',
      notes: 'Garden view',
      archived_at: null,
      current_booking_id: 'bk-2',
      current_guest_name: 'Somchai Jaidee',
      current_check_out_date: plus(1),
      created_at: '2026-11-01T03:00:00Z',
      updated_at: today,
    },
    {
      id: 'r-102',
      room_type_id: 'rt-1',
      room_type_name: 'Deluxe Double',
      room_type_capacity: 2,
      base_rate: 150_000,
      number: '102',
      floor: 1,
      status: 'available',
      notes: 'Near lift',
      archived_at: null,
      current_booking_id: null,
      current_guest_name: null,
      current_check_out_date: null,
      created_at: '2026-11-01T03:00:00Z',
      updated_at: '2026-12-01T03:00:00Z',
    },
    {
      id: 'r-103',
      room_type_id: 'rt-1',
      room_type_name: 'Deluxe Double',
      room_type_capacity: 2,
      base_rate: 150_000,
      number: '103',
      floor: 1,
      status: 'cleaning',
      notes: 'Corner room',
      archived_at: null,
      current_booking_id: null,
      current_guest_name: null,
      current_check_out_date: null,
      created_at: '2026-11-01T03:00:00Z',
      updated_at: today,
    },
    {
      id: 'r-104',
      room_type_id: 'rt-2',
      room_type_name: 'Standard Twin',
      room_type_capacity: 2,
      base_rate: 120_000,
      number: '104',
      floor: 1,
      status: 'out_of_order',
      notes: 'Air conditioning repair',
      archived_at: null,
      current_booking_id: null,
      current_guest_name: null,
      current_check_out_date: null,
      created_at: '2026-11-01T03:00:00Z',
      updated_at: today,
    },
    {
      id: 'r-201',
      room_type_id: 'rt-2',
      room_type_name: 'Standard Twin',
      room_type_capacity: 2,
      base_rate: 120_000,
      number: '201',
      floor: 2,
      status: 'available',
      notes: 'Quiet side',
      archived_at: null,
      current_booking_id: null,
      current_guest_name: null,
      current_check_out_date: null,
      created_at: '2026-11-01T03:00:00Z',
      updated_at: '2026-12-01T03:00:00Z',
    },
    {
      id: 'r-202',
      room_type_id: 'rt-2',
      room_type_name: 'Standard Twin',
      room_type_capacity: 2,
      base_rate: 120_000,
      number: '202',
      floor: 2,
      status: 'available',
      notes: 'Renovation hold',
      archived_at: '2026-11-15T03:00:00Z',
      current_booking_id: null,
      current_guest_name: null,
      current_check_out_date: null,
      created_at: '2026-11-01T03:00:00Z',
      updated_at: '2026-11-15T03:00:00Z',
    },
  ]
  const guests = [
    {
      id: 'g-1',
      full_name: 'Somchai Jaidee',
      phone: '081-234-5678',
      email: 'somchai@example.com',
      nationality: 'Thai',
      notes: 'Quiet room, late arrival',
      created_at: '2026-11-10T03:00:00Z',
      updated_at: '2026-11-10T03:00:00Z',
    },
    {
      id: 'g-2',
      full_name: 'Anna Müller',
      phone: '089-555-0101',
      email: 'anna.muller@example.com',
      nationality: 'German',
      notes: 'Vegetarian breakfast',
      created_at: '2026-11-12T03:00:00Z',
      updated_at: '2026-11-12T03:00:00Z',
    },
    {
      id: 'g-3',
      full_name: 'Niran Wong',
      phone: '02-555-0199',
      email: 'niran@example.com',
      nationality: 'Thai',
      notes: '',
      created_at: '2026-11-14T03:00:00Z',
      updated_at: '2026-11-14T03:00:00Z',
    },
  ]
  const guest = (id: string) => guests.find((row) => row.id === id)!
  const room = (id: string) => rooms.find((row) => row.id === id)!
  const booking = (overrides: Record<string, unknown>) => {
    const base = {
      adults: 2,
      children: 0,
      notes: '',
      checked_in_at: null,
      checked_out_at: null,
      cancelled_at: null,
      booked_at: '2026-12-20T03:00:00Z',
      created_at: '2026-12-20T03:00:00Z',
      updated_at: '2026-12-20T03:00:00Z',
      ...overrides,
    }
    const roomId = String(base.room_id)
    const guestId = String(base.guest_id)
    const checkIn = String(base.check_in_date)
    const checkOut = String(base.check_out_date)
    const nights = nightsBetween(checkIn, checkOut)
    const nightlyRate = Number(base.nightly_rate)
    return {
      ...base,
      room_number: room(roomId).number,
      room_type_name: room(roomId).room_type_name,
      guest_name: guest(guestId).full_name,
      guest_phone: guest(guestId).phone,
      guest_email: guest(guestId).email,
      check_in_date: checkIn,
      check_out_date: checkOut,
      nights,
      nightly_rate: nightlyRate,
      total_amount: nights * nightlyRate,
    }
  }
  const bookings = [
    booking({
      id: 'bk-1',
      room_id: 'r-102',
      guest_id: 'g-2',
      status: 'reserved',
      check_in_date: plus(2),
      check_out_date: plus(4),
      nightly_rate: 150_000,
      notes: 'Late arrival around 21:00',
      booked_at: iso(-300),
    }),
    booking({
      id: 'bk-2',
      room_id: 'r-101',
      guest_id: 'g-1',
      status: 'checked_in',
      check_in_date: today,
      check_out_date: plus(1),
      nightly_rate: 150_000,
      notes: 'Quiet room, late arrival',
      booked_at: '2026-12-20T03:00:00Z',
      checked_in_at: iso(-60),
    }),
    booking({
      id: 'bk-3',
      room_id: 'r-103',
      guest_id: 'g-3',
      status: 'checked_out',
      check_in_date: plus(-2),
      check_out_date: plus(-1),
      nightly_rate: 150_000,
      booked_at: '2026-12-18T03:00:00Z',
      checked_in_at: '2026-12-28T07:10:00Z',
      checked_out_at: '2026-12-29T04:05:00Z',
    }),
    booking({
      id: 'bk-4',
      room_id: 'r-201',
      guest_id: 'g-2',
      status: 'cancelled',
      check_in_date: plus(5),
      check_out_date: plus(7),
      nightly_rate: 120_000,
      cancelled_at: '2026-12-22T03:00:00Z',
    }),
    booking({
      id: 'bk-5',
      room_id: 'r-201',
      guest_id: 'g-3',
      status: 'no_show',
      check_in_date: plus(-3),
      check_out_date: plus(-2),
      nightly_rate: 120_000,
      booked_at: '2026-12-19T03:00:00Z',
    }),
  ]
  return { settings, roomTypes, rooms, guests, bookings }
}

type HotelState = ReturnType<typeof hotelFixture>

let counter = 0
const newId = (prefix: string) => `${prefix}-${++counter}`

const reply = (route: Route, status: number, body: unknown) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })

const fail = (route: Route, status: number, code: string, message: string) =>
  reply(route, status, { code, message })

/** Installs the stateful /v1 mock for one page and returns its mutable state. */
export const installHotelApi = async (page: Page, state: HotelState = hotelFixture()): Promise<HotelState> => {

  await page.route('**/v1/**', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const method = request.method()
    const path = url.pathname.replace(/^\/v1/, '')
    const body = method === 'GET' || method === 'HEAD' ? undefined : (request.postDataJSON() as Record<string, unknown> | null)
    const segments = path.split('/').filter(Boolean)
    const query = Object.fromEntries(url.searchParams.entries())

    // Settings
    if (path === '/settings' && method === 'GET') return reply(route, 200, state.settings)
    if (path === '/settings' && method === 'PUT' && body) {
      state.settings = { ...state.settings, ...(body as Partial<HotelState['settings']>), updated_at: iso() }
      return reply(route, 200, state.settings)
    }

    // Room types
    if (path === '/room-types' && method === 'GET') {
      const includeArchived = query.include_archived === 'true'
      return reply(route, 200, state.roomTypes.filter((type) => includeArchived || type.archived_at === null))
    }
    if (path === '/room-types' && method === 'POST' && body) {
      const created = {
        id: typeof body.id === 'string' ? body.id : newId('rt'),
        name: String(body.name),
        description: String(body.description ?? ''),
        capacity: Number(body.capacity),
        base_rate: Number(body.base_rate),
        amenities: Array.isArray(body.amenities) ? body.amenities.map(String) : [],
        archived_at: null,
        created_at: iso(),
        updated_at: iso(),
      }
      state.roomTypes.push(created)
      return reply(route, 200, created)
    }
    if (segments[0] === 'room-types' && segments[1]) {
      const type = state.roomTypes.find((row) => row.id === segments[1])
      if (!type) return fail(route, 404, 'NOT_FOUND', 'room type not found')
      if (method === 'GET') return reply(route, 200, type)
      if (method === 'PUT' && body) {
        Object.assign(type, {
          name: String(body.name),
          description: String(body.description ?? ''),
          capacity: Number(body.capacity),
          base_rate: Number(body.base_rate),
          amenities: Array.isArray(body.amenities) ? body.amenities.map(String) : [],
          updated_at: iso(),
        })
        return reply(route, 200, type)
      }
      if (method === 'POST' && segments[2] === 'archive') {
        const hasRooms = state.rooms.some((room) => room.room_type_id === type.id && room.archived_at === null)
        if (hasRooms) return fail(route, 409, 'CONFLICT', 'conflict: this room type still has active rooms; archive or move them first')
        type.archived_at = iso()
        type.updated_at = iso()
        return reply(route, 200, type)
      }
      if (method === 'POST' && segments[2] === 'restore') {
        type.archived_at = null
        type.updated_at = iso()
        return reply(route, 200, type)
      }
    }

    // Rooms
    if (path === '/rooms/available' && method === 'GET') {
      const checkIn = query.check_in
      const checkOut = query.check_out
      const exclude = query.exclude_booking
      const overlapping = new Set(
        state.bookings
          .filter(
            (booking) =>
              booking.id !== exclude &&
              (booking.status === 'reserved' || booking.status === 'checked_in') &&
              booking.check_in_date < checkOut &&
              booking.check_out_date > checkIn,
          )
          .map((booking) => booking.room_id),
      )
      const available = state.rooms.filter(
        (room) => room.archived_at === null && room.status !== 'out_of_order' && room.status !== 'occupied' && !overlapping.has(room.id),
      )
      return reply(route, 200, available)
    }
    if (path === '/rooms' && method === 'GET') {
      const includeArchived = query.include_archived === 'true'
      return reply(
        route,
        200,
        state.rooms.filter(
          (room) =>
            (includeArchived || room.archived_at === null) &&
            (!query.status || room.status === query.status) &&
            (!query.floor || String(room.floor) === query.floor) &&
            (!query.room_type_id || room.room_type_id === query.room_type_id),
        ),
      )
    }
    if (path === '/rooms' && method === 'POST' && body) {
      const type = state.roomTypes.find((row) => row.id === body!.room_type_id)
      if (!type) return fail(route, 404, 'NOT_FOUND', 'room type not found')
      const created = {
        id: typeof body.id === 'string' ? body.id : newId('r'),
        room_type_id: type.id,
        room_type_name: type.name,
        room_type_capacity: type.capacity,
        base_rate: type.base_rate,
        number: String(body.number),
        floor: Number(body.floor),
        status: 'available',
        notes: String(body.notes ?? ''),
        archived_at: null,
        current_booking_id: null,
        current_guest_name: null,
        current_check_out_date: null,
        created_at: iso(),
        updated_at: iso(),
      }
      state.rooms.push(created)
      return reply(route, 200, created)
    }
    if (segments[0] === 'rooms' && segments[1]) {
      const room = state.rooms.find((row) => row.id === segments[1])
      if (!room) return fail(route, 404, 'NOT_FOUND', 'room not found')
      if (method === 'GET') return reply(route, 200, room)
      if (method === 'PUT' && body) {
        const type = state.roomTypes.find((row) => row.id === body.room_type_id) ?? state.roomTypes.find((row) => row.id === room.room_type_id)!
        Object.assign(room, {
          room_type_id: type.id,
          room_type_name: type.name,
          room_type_capacity: type.capacity,
          base_rate: type.base_rate,
          number: String(body.number),
          floor: Number(body.floor),
          notes: String(body.notes ?? ''),
          updated_at: iso(),
        })
        return reply(route, 200, room)
      }
      if (method === 'POST' && segments[2] === 'status' && body) {
        if (room.status === 'occupied') return fail(route, 409, 'CONFLICT', 'conflict: an occupied room belongs to the checked-in booking')
        room.status = String(body.status)
        room.updated_at = iso()
        return reply(route, 200, room)
      }
      if (method === 'POST' && segments[2] === 'archive') {
        if (room.status === 'occupied') return fail(route, 409, 'CONFLICT', 'conflict: an occupied room cannot be archived')
        room.archived_at = iso()
        room.updated_at = iso()
        return reply(route, 200, room)
      }
      if (method === 'POST' && segments[2] === 'restore') {
        room.archived_at = null
        room.updated_at = iso()
        return reply(route, 200, room)
      }
    }

    // Guests
    if (path === '/guests' && method === 'GET') {
      const needle = (query.query ?? '').trim().toLowerCase()
      const rows = needle
        ? state.guests.filter((guest) =>
            [guest.full_name, guest.phone, guest.email, guest.nationality].some((value) => value.toLowerCase().includes(needle)),
          )
        : state.guests
      return reply(route, 200, rows)
    }
    if (path === '/guests' && method === 'POST' && body) {
      if (!body.phone && !body.email) return fail(route, 422, 'VALIDATION', 'a guest needs a phone number or an email address')
      const created = {
        id: typeof body.id === 'string' ? body.id : newId('g'),
        full_name: String(body.full_name),
        phone: String(body.phone ?? ''),
        email: String(body.email ?? ''),
        nationality: String(body.nationality ?? ''),
        notes: String(body.notes ?? ''),
        created_at: iso(),
        updated_at: iso(),
      }
      state.guests.push(created)
      return reply(route, 200, created)
    }
    if (segments[0] === 'guests' && segments[1]) {
      const guest = state.guests.find((row) => row.id === segments[1])
      if (!guest) return fail(route, 404, 'NOT_FOUND', 'guest not found')
      if (method === 'GET') return reply(route, 200, guest)
      if (method === 'PUT' && body) {
        Object.assign(guest, {
          full_name: String(body.full_name),
          phone: String(body.phone ?? ''),
          email: String(body.email ?? ''),
          nationality: String(body.nationality ?? ''),
          notes: String(body.notes ?? ''),
          updated_at: iso(),
        })
        return reply(route, 200, guest)
      }
    }

    // Bookings
    if (path === '/bookings' && method === 'GET') {
      return reply(
        route,
        200,
        state.bookings.filter((booking) => !query.status || booking.status === query.status),
      )
    }
    if (path === '/bookings' && method === 'POST' && body) {
      const room = state.rooms.find((row) => row.id === body!.room_id)
      if (!room) return fail(route, 404, 'NOT_FOUND', 'room not found')
      const overlap = state.bookings.some(
        (booking) =>
          booking.room_id === room.id &&
          (booking.status === 'reserved' || booking.status === 'checked_in') &&
          booking.check_in_date < String(body.check_out_date) &&
          booking.check_out_date > String(body.check_in_date),
      )
      if (overlap) return fail(route, 409, 'ROOM_UNAVAILABLE', 'ROOM_UNAVAILABLE: the room is already booked for those dates')
      const created = {
        id: typeof body.id === 'string' ? body.id : newId('bk'),
        room_id: room.id,
        room_number: room.number,
        room_type_name: room.room_type_name,
        guest_id: String(body.guest_id),
        guest_name: state.guests.find((guest) => guest.id === body.guest_id)?.full_name ?? 'Guest',
        guest_phone: state.guests.find((guest) => guest.id === body.guest_id)?.phone ?? '',
        guest_email: state.guests.find((guest) => guest.id === body.guest_id)?.email ?? '',
        status: 'reserved',
        check_in_date: String(body.check_in_date),
        check_out_date: String(body.check_out_date),
        nights: nightsBetween(String(body.check_in_date), String(body.check_out_date)),
        adults: Number(body.adults),
        children: Number(body.children ?? 0),
        nightly_rate: body.nightly_rate === undefined ? room.base_rate : Number(body.nightly_rate),
        total_amount: nightsBetween(String(body.check_in_date), String(body.check_out_date)) * Number(body.nightly_rate ?? room.base_rate),
        notes: String(body.notes ?? ''),
        booked_at: iso(),
        checked_in_at: null,
        checked_out_at: null,
        cancelled_at: null,
        created_at: iso(),
        updated_at: iso(),
      }
      state.bookings.push(created)
      return reply(route, 200, created)
    }
    if (segments[0] === 'bookings' && segments[1]) {
      const booking = state.bookings.find((row) => row.id === segments[1])
      if (!booking) return fail(route, 404, 'NOT_FOUND', 'booking not found')
      if (method === 'GET') return reply(route, 200, booking)
      if (method === 'PUT' && body) {
        const room = state.rooms.find((row) => row.id === body.room_id) ?? state.rooms.find((row) => row.id === booking.room_id)!
        Object.assign(booking, {
          room_id: room.id,
          room_number: room.number,
          room_type_name: room.room_type_name,
          guest_id: String(body.guest_id),
          guest_name: state.guests.find((guest) => guest.id === body.guest_id)?.full_name ?? booking.guest_name,
          guest_phone: state.guests.find((guest) => guest.id === body.guest_id)?.phone ?? '',
          guest_email: state.guests.find((guest) => guest.id === body.guest_id)?.email ?? '',
          check_in_date: String(body.check_in_date),
          check_out_date: String(body.check_out_date),
          nights: nightsBetween(String(body.check_in_date), String(body.check_out_date)),
          adults: Number(body.adults),
          children: Number(body.children ?? 0),
          nightly_rate: Number(body.nightly_rate),
          total_amount: nightsBetween(String(body.check_in_date), String(body.check_out_date)) * Number(body.nightly_rate),
          notes: String(body.notes ?? ''),
          updated_at: iso(),
        })
        return reply(route, 200, booking)
      }
      if (method === 'POST' && segments[2] === 'check-in') {
        const room = state.rooms.find((row) => row.id === booking.room_id)!
        if (booking.status !== 'reserved' || room.status !== 'available') {
          return fail(route, 409, 'ROOM_UNAVAILABLE', 'conflict: the room is not ready for check-in')
        }
        booking.status = 'checked_in'
        booking.checked_in_at = iso()
        booking.updated_at = iso()
        room.status = 'occupied'
        room.current_booking_id = booking.id
        room.current_guest_name = booking.guest_name
        room.current_check_out_date = booking.check_out_date
        room.updated_at = iso()
        return reply(route, 200, booking)
      }
      if (method === 'POST' && segments[2] === 'check-out') {
        const room = state.rooms.find((row) => row.id === booking.room_id)!
        booking.status = 'checked_out'
        booking.checked_out_at = iso()
        booking.updated_at = iso()
        if (room.status !== 'out_of_order') room.status = 'cleaning'
        room.current_booking_id = null
        room.current_guest_name = null
        room.current_check_out_date = null
        room.updated_at = iso()
        return reply(route, 200, booking)
      }
      if (method === 'POST' && segments[2] === 'cancel') {
        booking.status = 'cancelled'
        booking.cancelled_at = iso()
        booking.updated_at = iso()
        return reply(route, 200, booking)
      }
      if (method === 'POST' && segments[2] === 'no-show') {
        booking.status = 'no_show'
        booking.updated_at = iso()
        return reply(route, 200, booking)
      }
    }

    if (path === '/export' && method === 'GET') {
      return reply(route, 200, {
        settings: state.settings,
        room_types: state.roomTypes,
        rooms: state.rooms,
        guests: state.guests,
        bookings: state.bookings,
      })
    }

    const methodPath = `${method} ${path}`
    if (methodPath.includes('undefined')) return fail(route, 404, 'NOT_FOUND', 'not found')
    return fail(route, 404, 'NOT_FOUND', `not mocked: ${methodPath}`)
  })

  return state
}
