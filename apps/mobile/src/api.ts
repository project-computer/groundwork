import type { Visit } from '@vetcare/api-client'
import { defaultApiBaseUrl, getSessionApi } from './auth'

export const apiBaseUrl: string = defaultApiBaseUrl

/** Resolves the patient for a QR-scanned visit id. */
export const findVisit = async (visitId: string): Promise<Visit | null> => {
  const api = await getSessionApi()
  const visits = await api.listVisits()
  return visits.find((visit) => visit.id === visitId) ?? null
}
