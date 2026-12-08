import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { CHUNK_CHARS, joinChunks, splitText } from '../src/sync/chunks.ts'

describe('splitText', () => {
  it('keeps a short text in one chunk', () => {
    assert.deepEqual(splitText('hello'), ['hello'])
  })

  it('splits into bounded chunks that rejoin to the original', () => {
    const text = 'x'.repeat(CHUNK_CHARS * 2 + 17)
    const chunks = splitText(text)
    assert.equal(chunks.length, 3)
    assert.equal(joinChunks(chunks), text)
    assert.ok(chunks.every((chunk) => chunk.length <= CHUNK_CHARS))
  })

  it('never splits a surrogate pair (a lone half would corrupt in SQLite)', () => {
    const text = 'aaa😀bbb'
    const chunks = splitText(text, 4)
    assert.equal(joinChunks(chunks), text)
    assert.equal(chunks[0], 'aaa')
    for (const chunk of chunks) {
      assert.ok(!/[\uD800-\uDBFF]$/.test(chunk), 'chunk ends with a lone high surrogate')
      assert.ok(!/^[\uDC00-\uDFFF]/.test(chunk), 'chunk starts with a lone low surrogate')
    }
  })

  it('always returns at least one chunk', () => {
    assert.deepEqual(splitText(''), [''])
  })
})
