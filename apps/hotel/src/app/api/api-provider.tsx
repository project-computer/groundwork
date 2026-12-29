import { createContext, useContext, useMemo, type ReactNode } from 'react'
import { createApiClient, type HotelApiClient } from '@groundwork/hotel-api-client'

// Views and layouts import the wire types from here, never from the transport
// package: the provider is the single seam between the UI and the API.
export type {
  BookingStatus,
  BookingView,
  Guest,
  HotelExport,
  HotelSettings,
  RoomStatus,
  RoomType,
  RoomView,
} from '@groundwork/hotel-api-client'

export type { HotelApiClient }

const ApiContext = createContext<HotelApiClient | null>(null)

/**
 * In development the Vite server proxies `/v1` to the Rust API on :8788; in a
 * deployment the API is served under the same origin or VITE_API_URL names it.
 */
const defaultBaseUrl = (import.meta.env.VITE_API_URL as string | undefined) ?? ''

export const ApiProvider = ({
  children,
  client,
}: {
  children: ReactNode
  /** Injected by tests; production builds the real HTTP client once. */
  client?: HotelApiClient
}) => {
  const value = useMemo(() => client ?? createApiClient({ baseUrl: defaultBaseUrl }), [client])
  return <ApiContext.Provider value={value}>{children}</ApiContext.Provider>
}

export const useApi = (): HotelApiClient => {
  const client = useContext(ApiContext)
  if (!client) throw new Error('useApi must be used inside ApiProvider')
  return client
}
