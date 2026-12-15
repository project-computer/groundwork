/** Base64 <-> bytes (pure; FileSystem's string encoding bridge). */

const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

export const bytesToBase64 = (bytes: Uint8Array): string => {
  let out = ''
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0
    out += BASE64_ALPHABET[a >> 2]
    out += BASE64_ALPHABET[((a & 0x03) << 4) | (b >> 4)]
    out += i + 1 < bytes.length ? BASE64_ALPHABET[((b & 0x0f) << 2) | (c >> 6)] : '='
    out += i + 2 < bytes.length ? BASE64_ALPHABET[c & 0x3f] : '='
  }
  return out
}

export const base64ToBytes = (base64: string): Uint8Array => {
  const clean = base64.replace(/[^A-Za-z0-9+/=]/g, '')
  const bytes: number[] = []
  for (let i = 0; i < clean.length; i += 4) {
    const a = BASE64_ALPHABET.indexOf(clean[i])
    const b = BASE64_ALPHABET.indexOf(clean[i + 1])
    const c = clean[i + 2] === '=' ? -1 : BASE64_ALPHABET.indexOf(clean[i + 2])
    const d = clean[i + 3] === '=' ? -1 : BASE64_ALPHABET.indexOf(clean[i + 3])
    bytes.push((a << 2) | (b >> 4))
    if (c >= 0) bytes.push(((b & 0x0f) << 4) | (c >> 2))
    if (d >= 0) bytes.push(((c & 0x03) << 6) | d)
  }
  return Uint8Array.from(bytes)
}
