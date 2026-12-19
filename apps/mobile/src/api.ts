import { createApiClient } from '@vetcare/api-client'
import type { Visit } from '@vetcare/api-client'

export const apiBaseUrl: string =
  process.env.EXPO_PUBLIC_API_URL ?? 'http://127.0.0.1:8787'

export const api = createApiClient({ baseUrl: apiBaseUrl })

/** Resolves the patient for a QR-scanned visit id. */
export const findVisit = async (visitId: string): Promise<Visit | null> => {
  const visits = await api.listVisits()
  return visits.find((visit) => visit.id === visitId) ?? null
}
