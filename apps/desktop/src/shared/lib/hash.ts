import { documentFingerprint } from '@groundwork/clinic-core/sync/engine'
import type { FingerprintPort } from '@groundwork/clinic-core/ports'

export const sha256Hex = async (bytes: Uint8Array): Promise<string> => {
  const digest = await crypto.subtle.digest('SHA-256', bytes.slice())
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

export const fingerprintPort: FingerprintPort = {
  fingerprint: documentFingerprint,
  sha256Hex,
}
