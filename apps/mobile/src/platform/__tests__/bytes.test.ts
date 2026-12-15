import { describe, expect, it } from '@jest/globals'
import { base64ToBytes, bytesToBase64, sha256Hex, utf8Bytes } from '../bytes'

describe('sha256Hex', () => {
  it('matches the empty-string vector', () => {
    expect(sha256Hex(new Uint8Array(0))).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')
  })

  it('matches the "abc" vector', () => {
    expect(sha256Hex(utf8Bytes('abc'))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
  })

  it('matches the 56-byte multi-block vector', () => {
    expect(sha256Hex(utf8Bytes('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq'))).toBe(
      '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1',
    )
  })
})

describe('utf8Bytes + base64 round-trip', () => {
  it('encodes Thai as UTF-8 bytes', () => {
    // 'ก' is U+0E01 -> E0 B8 81 in UTF-8.
    expect([...utf8Bytes('ก')]).toEqual([0xe0, 0xb8, 0x81])
  })

  it('round-trips binary bytes through base64', () => {
    const bytes = Uint8Array.from([0, 1, 2, 250, 251, 252, 253, 254, 255, 10, 20])
    expect(base64ToBytes(bytesToBase64(bytes))).toEqual(bytes)
  })

  it('decodes padded base64', () => {
    expect(base64ToBytes('aGk=')).toEqual(utf8Bytes('hi'))
    expect(bytesToBase64(utf8Bytes('hi'))).toBe('aGk=')
  })
})
