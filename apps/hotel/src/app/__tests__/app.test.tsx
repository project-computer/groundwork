import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { i18n } from '@lingui/core'
import type {
  BookingView,
  Guest,
  HotelApiClient,
  HotelSettings,
  RoomType,
  RoomView,
} from '@groundwork/hotel-api-client'
import { App } from '../App'

/**
 * Shell and room-board behaviour against a fake API client: the back office
 * must show the board, let staff move a room to cleaning through the API, and
 * reach every other view.
 */

const settings: HotelSettings = {
  name: 'Baan Test',
  address: '1 Test Road',
  phone: '020000000',
  email: 'stay@example.com',
  currency: 'THB',
  check_in_time: '14:00',
  check_out_time: '12:00',
  updated_at: '2026-12-29T00:00:00Z',
}

const deluxe: RoomType = {
  id: 'type-1',
  name: 'Deluxe',
  description: 'Garden wing',
  capacity: 2,
  base_rate: 150000,
  amenities: ['Wi-Fi'],
  archived_at: null,
  created_at: '2026-12-29T00:00:00Z',
  updated_at: '2026-12-29T00:00:00Z',
}

const room101: RoomView = {
  id: 'room-1',
  room_type_id: 'type-1',
  room_type_name: 'Deluxe',
  room_type_capacity: 2,
  base_rate: 150000,
  number: '101',
  floor: 1,
  status: 'available',
  notes: '',
  archived_at: null,
  current_booking_id: null,
  current_guest_name: null,
  current_check_out_date: null,
  created_at: '2026-12-29T00:00:00Z',
  updated_at: '2026-12-29T00:00:00Z',
}

const room102: RoomView = {
  ...room101,
  id: 'room-2',
  number: '102',
  status: 'occupied',
  current_booking_id: 'booking-1',
  current_guest_name: 'Somchai Jaidee',
  current_check_out_date: '2027-01-02',
}

const guest: Guest = {
  id: 'guest-1',
  full_name: 'Somchai Jaidee',
  phone: '0812345678',
  email: 'somchai@example.com',
  nationality: 'Thai',
  notes: '',
  created_at: '2026-12-29T00:00:00Z',
  updated_at: '2026-12-29T00:00:00Z',
}

const booking: BookingView = {
  id: 'booking-1',
  room_id: 'room-2',
  room_number: '102',
  room_type_name: 'Deluxe',
  guest_id: 'guest-1',
  guest_name: 'Somchai Jaidee',
  guest_phone: '0812345678',
  guest_email: 'somchai@example.com',
  status: 'checked_in',
  check_in_date: '2026-12-29',
  check_out_date: '2027-01-02',
  nights: 4,
  adults: 2,
  children: 0,
  nightly_rate: 150000,
  total_amount: 600000,
  notes: '',
  booked_at: '2026-12-29T00:00:00Z',
  checked_in_at: '2026-12-29T06:00:00Z',
  checked_out_at: null,
  cancelled_at: null,
  created_at: '2026-12-29T00:00:00Z',
  updated_at: '2026-12-29T00:00:00Z',
}

const fakeClient = () => {
  const client = {
    getSettings: vi.fn(async () => settings),
    listRoomTypes: vi.fn(async () => [deluxe]),
    listRooms: vi.fn(async () => [room101, room102]),
    setRoomStatus: vi.fn(async (id: string) => ({ ...room101, id, status: 'cleaning' })),
    listBookings: vi.fn(async () => [booking]),
    listGuests: vi.fn(async () => [guest]),
  }
  return client as unknown as HotelApiClient & {
    setRoomStatus: ReturnType<typeof vi.fn>
    listBookings: ReturnType<typeof vi.fn>
  }
}

let container: HTMLDivElement
let root: Root

const flush = async () => {
  await act(async () => {
    await Promise.resolve()
  })
  await act(async () => {
    await Promise.resolve()
  })
}

const renderApp = async (client: HotelApiClient) => {
  await act(async () => {
    root.render(<App client={client} />)
  })
  await flush()
}

const click = async (element: Element) => {
  await act(async () => {
    element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
  })
  await flush()
}

const buttonByText = (label: string): HTMLButtonElement => {
  const button = [...document.querySelectorAll('button')].find((candidate) =>
    (candidate.textContent ?? '').includes(label),
  )
  if (!button) throw new Error(`button not found: ${label}`)
  return button as HTMLButtonElement
}

const nav = () => document.querySelector<HTMLElement>('[aria-label="Main navigation"]')!

beforeEach(() => {
  window.localStorage.clear()
  i18n.activate('en')
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  window.localStorage.clear()
  i18n.activate('en')
})

describe('hotel back office shell', () => {
  it('opens on the room board with the hotel name and every view reachable', async () => {
    const client = fakeClient()
    await renderApp(client)

    const links = [...nav().querySelectorAll('button')].map((b) => b.textContent?.trim())
    expect(links).toEqual(['Rooms', 'Bookings', 'Guests', 'Room types', 'Settings'])

    // The room board shows the rooms grouped on their floor, the live counts,
    // and who is staying in the occupied room.
    const text = document.body.textContent ?? ''
    expect(text).toContain('Baan Test')
    expect(text).toContain('101')
    expect(text).toContain('102')
    expect(text).toContain('Somchai Jaidee until')
    expect(text).toContain('Floor 1')
  })

  it('moves an available room to cleaning through the API', async () => {
    const client = fakeClient()
    await renderApp(client)

    const roomCard = document.querySelector<HTMLElement>('[aria-label="Room 101"]')!
    const markCleaning = [...roomCard.querySelectorAll('button')].find(
      (button) => button.textContent?.trim() === 'Mark cleaning',
    )!
    await click(markCleaning)

    expect(client.setRoomStatus).toHaveBeenCalledWith('room-1', { status: 'cleaning' })

    // An occupied room cannot be set by hand: it shows no manual status buttons.
    const occupiedCard = document.querySelector<HTMLElement>('[aria-label="Room 102"]')!
    const occupiedButtons = [...occupiedCard.querySelectorAll('button')].map((b) => b.textContent?.trim())
    expect(occupiedButtons).not.toContain('Mark cleaning')
    expect(occupiedButtons).not.toContain('Mark available')
  })

  it('shows the booking row and the hotel settings form when switching views', async () => {
    const client = fakeClient()
    await renderApp(client)

    await click(buttonByText('Bookings'))
    expect(client.listBookings).toHaveBeenCalled()
    expect(document.body.textContent).toContain('Somchai Jaidee')
    expect(document.body.textContent).toContain('Checked in')

    await click(buttonByText('Settings'))
    const nameInput = document.querySelector<HTMLInputElement>('#settings-name')
    expect(nameInput).not.toBeNull()
    expect(nameInput?.value).toBe('Baan Test')
  })

  it('switches the interface to Thai when the language toggle is pressed', async () => {
    const client = fakeClient()
    await renderApp(client)

    const toggle = document.querySelector<HTMLButtonElement>('[aria-label="Switch language to Thai"]')!
    await click(toggle)
    expect(document.body.textContent).toContain('ห้องพัก')
    expect(document.body.textContent).toContain('เพิ่มห้อง')

    const back = document.querySelector<HTMLButtonElement>('[aria-label="เปลี่ยนภาษาเป็นภาษาอังกฤษ"]')!
    await click(back)
    expect(document.body.textContent).toContain('Rooms')
  })
})
