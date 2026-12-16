import { documentFingerprint } from '@groundwork/clinic-core/sync/engine'
import type { FingerprintPort } from '@groundwork/clinic-core/ports'

/** SHA-256 hex digest of bytes — the retry/dedupe key for attachments and
 * the integrity check for backups. */
export const sha256Hex = async (bytes: Uint8Array): Promise<string> => {
  const digest = await crypto.subtle.digest('SHA-256', bytes.slice())
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

/** The desktop `FingerprintPort`: core FNV fingerprint for sync ids +
 * WebCrypto SHA-256 for attachment/backup integrity. */
export const fingerprintPort: FingerprintPort = {
  fingerprint: documentFingerprint,
  sha256Hex,
}
