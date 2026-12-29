import type {
  BookingStatus,
  BookingView,
  Guest,
  HotelExport,
  HotelSettings,
  NewBookingRequest,
  NewGuestRequest,
  NewRoomRequest,
  NewRoomTypeRequest,
  RoomStatus,
  RoomType,
  RoomView,
  SetRoomStatusRequest,
  UpdateBookingRequest,
  UpdateGuestRequest,
  UpdateRoomRequest,
  UpdateRoomTypeRequest,
  UpdateSettingsRequest,
} from './generated'

export type ApiError = Error & {
  status: number
  code: string
}

export const apiError = (
  status: number,
  code: string,
  message: string,
): ApiError => Object.assign(new Error(message), { status, code })

export type RoomFilters = {
  status?: RoomStatus
  floor?: number
  roomTypeId?: string
  includeArchived?: boolean
}

export type AvailableRoomsQuery = {
  checkIn: string
  checkOut: string
  excludeBooking?: string
}

export type BookingFilters = {
  status?: BookingStatus
  roomId?: string
  guestId?: string
  from?: string
  to?: string
}

export type HotelApiClient = {
  getSettings: () => Promise<HotelSettings>
  updateSettings: (body: UpdateSettingsRequest) => Promise<HotelSettings>
  listRoomTypes: (includeArchived?: boolean) => Promise<RoomType[]>
  getRoomType: (id: string) => Promise<RoomType>
  createRoomType: (body: NewRoomTypeRequest) => Promise<RoomType>
  updateRoomType: (id: string, body: UpdateRoomTypeRequest) => Promise<RoomType>
  archiveRoomType: (id: string) => Promise<RoomType>
  restoreRoomType: (id: string) => Promise<RoomType>
  listRooms: (filters?: RoomFilters) => Promise<RoomView[]>
  getRoom: (id: string) => Promise<RoomView>
  listAvailableRooms: (query: AvailableRoomsQuery) => Promise<RoomView[]>
  createRoom: (body: NewRoomRequest) => Promise<RoomView>
  updateRoom: (id: string, body: UpdateRoomRequest) => Promise<RoomView>
  setRoomStatus: (id: string, body: SetRoomStatusRequest) => Promise<RoomView>
  archiveRoom: (id: string) => Promise<RoomView>
  restoreRoom: (id: string) => Promise<RoomView>
  listGuests: (query?: string) => Promise<Guest[]>
  getGuest: (id: string) => Promise<Guest>
  createGuest: (body: NewGuestRequest) => Promise<Guest>
  updateGuest: (id: string, body: UpdateGuestRequest) => Promise<Guest>
  listBookings: (filters?: BookingFilters) => Promise<BookingView[]>
  getBooking: (id: string) => Promise<BookingView>
  createBooking: (body: NewBookingRequest) => Promise<BookingView>
  updateBooking: (id: string, body: UpdateBookingRequest) => Promise<BookingView>
  checkInBooking: (id: string) => Promise<BookingView>
  checkOutBooking: (id: string) => Promise<BookingView>
  cancelBooking: (id: string) => Promise<BookingView>
  markBookingNoShow: (id: string) => Promise<BookingView>
  exportData: () => Promise<HotelExport>
}

export type ApiClientOptions = {
  baseUrl: string
  fetch?: typeof fetch
}

type ErrorBody = {
  code?: string
  message?: string
}

type QueryValue = string | number | boolean | undefined

/**
 * Serialises the defined query parameters. Keys are camelCase in TypeScript
 * and snake_case on the wire (`roomTypeId` -> `room_type_id`).
 */
export const toQueryString = (params: Record<string, QueryValue>): string => {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined) continue
    const wireKey = key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`)
    search.set(wireKey, String(value))
  }
  const encoded = search.toString()
  return encoded === '' ? '' : `?${encoded}`
}

export const createApiClient = ({
  baseUrl,
  fetch: fetchImpl = fetch,
}: ApiClientOptions): HotelApiClient => {
  const request = async <T>(path: string, init?: RequestInit): Promise<T> => {
    const headers: Record<string, string> = { accept: 'application/json' }
    if (init?.body !== undefined) headers['content-type'] = 'application/json'
    const response = await fetchImpl(`${baseUrl}${path}`, {
      ...init,
      headers: { ...headers, ...(init?.headers as Record<string, string> | undefined) },
    })
    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as ErrorBody | null
      throw apiError(
        response.status,
        body?.code ?? 'HTTP_ERROR',
        body?.message ?? response.statusText,
      )
    }
    return (await response.json()) as T
  }
  const post = <T>(path: string) => request<T>(path, { method: 'POST' })
  const send = <T>(path: string, body: object) =>
    request<T>(path, { method: 'POST', body: JSON.stringify(body) })
  const put = <T>(path: string, body: object) =>
    request<T>(path, { method: 'PUT', body: JSON.stringify(body) })

  return {
    getSettings: () => request('/v1/settings'),
    updateSettings: (body) => put('/v1/settings', body),

    listRoomTypes: (includeArchived = false) =>
      request(`/v1/room-types${toQueryString({ includeArchived: includeArchived ? true : undefined })}`),
    getRoomType: (id) => request(`/v1/room-types/${id}`),
    createRoomType: (body) => send('/v1/room-types', body),
    updateRoomType: (id, body) => put(`/v1/room-types/${id}`, body),
    archiveRoomType: (id) => post(`/v1/room-types/${id}/archive`),
    restoreRoomType: (id) => post(`/v1/room-types/${id}/restore`),

    listRooms: (filters = {}) =>
      request(
        `/v1/rooms${toQueryString({
          status: filters.status,
          floor: filters.floor,
          roomTypeId: filters.roomTypeId,
          includeArchived: filters.includeArchived ? true : undefined,
        })}`,
      ),
    getRoom: (id) => request(`/v1/rooms/${id}`),
    listAvailableRooms: (query) =>
      request(
        `/v1/rooms/available${toQueryString({
          checkIn: query.checkIn,
          checkOut: query.checkOut,
          excludeBooking: query.excludeBooking,
        })}`,
      ),
    createRoom: (body) => send('/v1/rooms', body),
    updateRoom: (id, body) => put(`/v1/rooms/${id}`, body),
    setRoomStatus: (id, body) => send(`/v1/rooms/${id}/status`, body),
    archiveRoom: (id) => post(`/v1/rooms/${id}/archive`),
    restoreRoom: (id) => post(`/v1/rooms/${id}/restore`),

    listGuests: (query) =>
      request(
        query === undefined || query.trim() === ''
          ? '/v1/guests'
          : `/v1/guests?query=${encodeURIComponent(query.trim())}`,
      ),
    getGuest: (id) => request(`/v1/guests/${id}`),
    createGuest: (body) => send('/v1/guests', body),
    updateGuest: (id, body) => put(`/v1/guests/${id}`, body),

    listBookings: (filters = {}) =>
      request(
        `/v1/bookings${toQueryString({
          status: filters.status,
          roomId: filters.roomId,
          guestId: filters.guestId,
          from: filters.from,
          to: filters.to,
        })}`,
      ),
    getBooking: (id) => request(`/v1/bookings/${id}`),
    createBooking: (body) => send('/v1/bookings', body),
    updateBooking: (id, body) => put(`/v1/bookings/${id}`, body),
    checkInBooking: (id) => post(`/v1/bookings/${id}/check-in`),
    checkOutBooking: (id) => post(`/v1/bookings/${id}/check-out`),
    cancelBooking: (id) => post(`/v1/bookings/${id}/cancel`),
    markBookingNoShow: (id) => post(`/v1/bookings/${id}/no-show`),

    exportData: () => request('/v1/export'),
  }
}
