import { sha256Hex, sha256OfString, utf8Bytes } from '../sha256'

describe('sha256 (pure TS, FIPS 180-4 vectors)', () => {
  it('hashes the empty string', () => {
    expect(sha256OfString('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')
  })

  it('hashes "abc"', () => {
    expect(sha256OfString('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
  })

  it('hashes the 56-byte NIST vector (padding edge)', () => {
    expect(sha256OfString('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq')).toBe(
      '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1',
    )
  })

  it('hashes raw bytes identically to their UTF-8 string form', () => {
    expect(sha256Hex(utf8Bytes('vetcare'))).toBe(sha256OfString('vetcare'))
  })
})
