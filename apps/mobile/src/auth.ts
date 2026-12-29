import * as SecureStore from 'expo-secure-store'
import {
  apiError,
  createApiClient,
  type ApiClient,
} from '@vetcare/api-client'

/**
 * Device identity and bearer token for the mobile companion (ADR-0047).
 * The token is kept in the OS keychain/keystore via expo-secure-store and is
 * never written to the SQLite media queue or app logs.
 */

const SESSION_KEY = 'vetcare.device.session.v1'

export const defaultApiBaseUrl =
  process.env.EXPO_PUBLIC_API_URL ?? 'http://127.0.0.1:8787'

export type MobileSession = {
  baseUrl: string
  token: string
  clinicId: string
  deviceId: string
  deviceName: string
}

export const loadSession = async (): Promise<MobileSession | null> => {
  try {
    const raw = await SecureStore.getItemAsync(SESSION_KEY)
    if (raw === null) return null
    const parsed = JSON.parse(raw) as Partial<MobileSession> | null
    if (
      parsed === null ||
      typeof parsed.baseUrl !== 'string' ||
      typeof parsed.token !== 'string' ||
      typeof parsed.clinicId !== 'string' ||
      typeof parsed.deviceId !== 'string'
    ) {
      return null
    }
    return {
      baseUrl: parsed.baseUrl,
      token: parsed.token,
      clinicId: parsed.clinicId,
      deviceId: parsed.deviceId,
      deviceName:
        typeof parsed.deviceName === 'string' && parsed.deviceName.trim() !== ''
          ? parsed.deviceName
          : 'Mobile device',
    }
  } catch {
    return null
  }
}

export const saveSession = async (session: MobileSession): Promise<void> => {
  await SecureStore.setItemAsync(SESSION_KEY, JSON.stringify(session))
}

export const clearSession = async (): Promise<void> => {
  await SecureStore.deleteItemAsync(SESSION_KEY)
}

export const isAuthError = (error: unknown): boolean => {
  if (typeof error !== 'object' || error === null || !('status' in error)) {
    return false
  }
  const status = (error as { status: unknown }).status
  return status === 401 || status === 403
}

export const createSessionApi = (session: MobileSession): ApiClient =>
  createApiClient({ baseUrl: session.baseUrl, token: session.token })

export const getSessionApi = async (): Promise<ApiClient> => {
  const session = await loadSession()
  if (session === null) {
    throw apiError(
      401,
      'NOT_ENROLLED',
      'This device is not connected to a clinic. Enter the enrolment token to connect it.',
    )
  }
  return createSessionApi(session)
}

const normaliseBaseUrl = (url: string): string => url.trim().replace(/\/+$/, '')

const isSecureServerUrl = (target: string): boolean => {
  try {
    const parsed = new URL(target)
    if (parsed.username || parsed.password) return false
    if (parsed.protocol === 'https:') return true
    if (parsed.protocol === 'http:') {
      return ['localhost', '127.0.0.1', '[::1]', '10.0.2.2'].includes(
        parsed.hostname,
      )
    }
    return false
  } catch {
    return false
  }
}

/**
 * Exchanges the clinic enrolment token for this device's own bearer token.
 * The enrolment token is never stored on the device.
 */
export const enrolDevice = async (input: {
  url: string
  deviceName: string
  enrolmentToken: string
}): Promise<MobileSession> => {
  const baseUrl = normaliseBaseUrl(input.url)
  if (!isSecureServerUrl(baseUrl)) {
    throw apiError(
      400,
      'INVALID_INPUT',
      'Enter the server address starting with https:// (http:// is only allowed for localhost).',
    )
  }
  const deviceName = input.deviceName.trim()
  if (deviceName === '') {
    throw apiError(400, 'INVALID_INPUT', 'Enter a name for this device.')
  }
  const enrolmentToken = input.enrolmentToken.trim()
  if (enrolmentToken === '') {
    throw apiError(
      400,
      'INVALID_INPUT',
      'Enter the enrolment token from the clinic administrator.',
    )
  }

  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 30_000)
  let response: Response
  try {
    response = await fetch(`${baseUrl}/v1/devices/enrol`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        enrolment_token: enrolmentToken,
        device_name: deviceName,
      }),
      signal: controller.signal,
    })
  } catch {
    throw apiError(
      0,
      'NETWORK',
      'The sync server could not be reached. Check the address and connection.',
    )
  } finally {
    clearTimeout(timeout)
  }

  if (!response.ok) {
    if (response.status === 401) {
      throw apiError(
        401,
        'UNAUTHORIZED',
        'The enrolment token was refused. Check it with the clinic administrator.',
      )
    }
    if (response.status === 429) {
      throw apiError(
        429,
        'RATE_LIMITED',
        'Too many enrolment attempts. Wait a minute and try again.',
      )
    }
    const body = (await response.json().catch(() => null)) as {
      message?: string
    } | null
    throw apiError(
      response.status,
      'ENROL_FAILED',
      body?.message ?? `The server refused enrolment (${response.status}).`,
    )
  }

  const body = (await response.json()) as {
    device_id?: string
    clinic_id?: string
    device_token?: string
  }
  if (
    typeof body.device_id !== 'string' ||
    typeof body.clinic_id !== 'string' ||
    typeof body.device_token !== 'string'
  ) {
    throw apiError(
      500,
      'INVALID_RESPONSE',
      'The server returned an incomplete enrolment response.',
    )
  }
  const session: MobileSession = {
    baseUrl,
    token: body.device_token,
    clinicId: body.clinic_id,
    deviceId: body.device_id,
    deviceName,
  }
  await saveSession(session)
  return session
}
