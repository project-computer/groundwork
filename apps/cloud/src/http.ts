/** Small HTTP helpers shared by the Worker's routes: JSON, errors, bounded reads. */

export const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })

export const apiError = (
  status: number,
  code: string,
  message: string,
  extra: Record<string, unknown> = {},
): Response => json({ error: code, message, ...extra }, status)

export type LimitedBody = { ok: true; text: string } | { ok: false }

/**
 * Reads a request body without trusting Content-Length and without ever
 * buffering more than `maxBytes` (the Worker's memory is shared by every
 * request in the isolate). The same pattern the notebook reference uses.
 */
export const readTextWithinLimit = async (
  request: Request,
  maxBytes: number,
): Promise<LimitedBody> => {
  const declared = Number(request.headers.get('Content-Length'))
  if (Number.isFinite(declared) && declared > maxBytes) return { ok: false }
  if (!request.body) return { ok: true, text: '' }

  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    while (true) {
      // Sequential on purpose: the stream is read in order, one chunk at a time.
      // oxlint-disable-next-line no-await-in-loop
      const { done, value } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > maxBytes) {
        // oxlint-disable-next-line no-await-in-loop
        await reader.cancel().catch(() => {})
        return { ok: false }
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }

  const bytes = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return { ok: true, text: new TextDecoder().decode(bytes) }
}

export type JsonBody =
  | { ok: true; value: Record<string, unknown> }
  | { ok: false; response: Response }

export const readJsonBody = async (request: Request, maxBytes: number): Promise<JsonBody> => {
  const body = await readTextWithinLimit(request, maxBytes)
  if (!body.ok) return { ok: false, response: apiError(413, 'payload_too_large', 'The request body is too large.') }
  try {
    const value: unknown = JSON.parse(body.text)
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('not an object')
    return { ok: true, value: value as Record<string, unknown> }
  } catch {
    return { ok: false, response: apiError(400, 'invalid_request', 'The request body must be a JSON object.') }
  }
}

export const bearerToken = (request: Request): string | null =>
  /^Bearer\s+(.+)$/i.exec(request.headers.get('Authorization') ?? '')?.[1]?.trim() || null

export const toHex = (bytes: Uint8Array): string =>
  [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')

export const sha256Hex = async (text: string): Promise<string> =>
  toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))))

export const nowIso = (): string => new Date().toISOString()
