import type {
  EntityRecord,
  PullBatch,
  SyncTransport,
} from '@vetcare/sync-engine'
import type {
  AmendmentRequest,
  ConfirmRequest,
  FinalizeRequest,
  MediaUrlResponse,
  Mutation,
  NewPatientRequest,
  NewVisitRequest,
  PatientSummary,
  PresignRequest,
  PresignResponse,
  PullResponse,
  PushResponse,
  Visit,
  VisitAmendment,
  VisitAttachment,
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

export type ApiClient = {
  listPatients: (query?: string) => Promise<PatientSummary[]>
  createPatient: (body: NewPatientRequest) => Promise<PatientSummary>
  listVisits: (status?: 'draft' | 'finalized') => Promise<Visit[]>
  createVisit: (body: NewVisitRequest) => Promise<Visit>
  push: (mutations: Mutation[]) => Promise<PushResponse>
  pull: (since?: number | null) => Promise<PullResponse>
  finalizeVisit: (visitId: string, body: FinalizeRequest) => Promise<Visit>
  amendVisit: (
    visitId: string,
    body: AmendmentRequest,
  ) => Promise<VisitAmendment>
  presignMedia: (body: PresignRequest) => Promise<PresignResponse>
  confirmMedia: (body: ConfirmRequest) => Promise<VisitAttachment>
  mediaUrl: (attachmentId: string) => Promise<MediaUrlResponse>
}

export type ApiClientOptions = {
  baseUrl: string
  /** Device bearer token; omitted only for unauthenticated enrolment calls. */
  token?: string
  fetch?: typeof fetch
}

type ErrorBody = {
  code?: string
  message?: string
}

export const createApiClient = ({
  baseUrl,
  token,
  fetch: fetchImpl = fetch,
}: ApiClientOptions): ApiClient => {
  const request = async <T>(
    path: string,
    init?: RequestInit,
  ): Promise<T> => {
    const response = await fetchImpl(`${baseUrl}${path}`, {
      ...init,
      headers: {
        'content-type': 'application/json',
        ...(token === undefined ? {} : { authorization: `Bearer ${token}` }),
        ...init?.headers,
      },
    })
    if (!response.ok) {
      const body = (await response
        .json()
        .catch(() => null)) as ErrorBody | null
      throw apiError(
        response.status,
        body?.code ?? 'HTTP_ERROR',
        body?.message ?? response.statusText,
      )
    }
    return (await response.json()) as T
  }

  return {
    listPatients: (query) =>
      request(
        query === undefined || query === ''
          ? '/v1/patients'
          : `/v1/patients?query=${encodeURIComponent(query)}`,
      ),
    createPatient: (body) =>
      request('/v1/patients', {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    listVisits: (status) =>
      request(
        status === undefined
          ? '/v1/visits'
          : `/v1/visits?status=${encodeURIComponent(status)}`,
      ),
    createVisit: (body) =>
      request('/v1/visits', {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    push: (mutations) =>
      request('/v1/sync/push', {
        method: 'POST',
        body: JSON.stringify({ mutations }),
      }),
    pull: (since) =>
      request(
        since === null || since === undefined
          ? '/v1/sync/pull'
          : `/v1/sync/pull?since=${encodeURIComponent(since)}`,
      ),
    finalizeVisit: (visitId, body) =>
      request(`/v1/visits/${visitId}/finalize`, {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    amendVisit: (visitId, body) =>
      request(`/v1/visits/${visitId}/amendments`, {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    presignMedia: (body) =>
      request('/v1/media/presign', {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    confirmMedia: (body) =>
      request('/v1/media/confirm', {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    mediaUrl: (attachmentId) =>
      request(`/v1/media/${encodeURIComponent(attachmentId)}/url`),
  }
}

export const uploadToPresignedUrl = async (
  uploadUrl: string,
  file: Blob,
  contentType: string,
  fetchImpl: typeof fetch = fetch,
): Promise<void> => {
  const response = await fetchImpl(uploadUrl, {
    method: 'PUT',
    body: file,
    headers: { 'content-type': contentType },
  })
  if (!response.ok) {
    throw apiError(
      response.status,
      'UPLOAD_FAILED',
      `object storage rejected the upload (${response.status})`,
    )
  }
}

const record = (
  entityType: string,
  entityId: string,
  data: object,
  updatedAt: string,
): EntityRecord => ({
  entity_type: entityType,
  entity_id: entityId,
  data: data as Record<string, unknown>,
  updated_at: updatedAt,
})

/** Turns the typed HTTP client into the sync engine's transport boundary. */
export const createSyncTransport = (client: ApiClient): SyncTransport => ({
  push: (mutations) => client.push(mutations as Mutation[]),
  pull: async (since): Promise<PullBatch> => {
    const response = await client.pull(since)
    return {
      server_time: response.server_time,
      cursor: response.cursor,
      entities: [
        ...response.owners.map((owner) =>
          record('owner', owner.id, owner, owner.updated_at),
        ),
        ...response.patients.map((patient) =>
          record('patient', patient.id, patient, patient.updated_at),
        ),
        ...response.visits.map((visit) =>
          record('visit', visit.id, visit, visit.updated_at),
        ),
        ...response.treatments.map((row) =>
          record('visit_treatment', row.id, row, row.updated_at),
        ),
        ...response.prescriptions.map((row) =>
          record('visit_prescription', row.id, row, row.updated_at),
        ),
        ...response.attachments.map((row) =>
          record('attachment', row.id, row, row.updated_at),
        ),
        ...response.amendments.map((row) =>
          record('visit_amendment', row.id, row, row.created_at),
        ),
      ],
    }
  },
})
