import { describe, expect, it } from 'vitest'
import { hasNoteImages, insertTextAt, noteImageIds, noteImageToken, parseNoteSegments } from '../note-images'

describe('inline note image tokens', () => {
  it('round-trips text and attachment references in order', () => {
    const tokenA = noteImageToken('att-1', 'Skin lesion')
    const tokenB = noteImageToken('att-2', 'Pasted image')
    const text = `Wound on left flank.\n${tokenA}\nHealing well.\n${tokenB}`
    expect(parseNoteSegments(text)).toEqual([
      { type: 'text', value: 'Wound on left flank.\n' },
      { type: 'image', id: 'att-1', alt: 'Skin lesion' },
      { type: 'text', value: '\nHealing well.\n' },
      { type: 'image', id: 'att-2', alt: 'Pasted image' },
    ])
    expect(hasNoteImages(text)).toBe(true)
    expect(noteImageIds(`${text}\n${tokenA}`)).toEqual(['att-1', 'att-2'])
  })

  it('leaves plain text alone and sanitizes alt text characters', () => {
    expect(parseNoteSegments('Just a note')).toEqual([{ type: 'text', value: 'Just a note' }])
    expect(hasNoteImages('Just a note')).toBe(false)
    expect(noteImageToken('id-1', 'line [one]\nline two')).toBe('![line one line two](attachment:id-1)')
  })

  it('inserts at a caret and clamps out-of-range selections', () => {
    expect(insertTextAt('Hx: vomiting', 3, 3, '![img](attachment:a) ')).toEqual({
      value: 'Hx:![img](attachment:a)  vomiting',
      caret: 24,
    })
    expect(insertTextAt('abc', 99, 120, '!')).toEqual({ value: 'abc!', caret: 4 })
    expect(insertTextAt('abcdef', 4, 1, 'X')).toEqual({ value: 'abcdXef', caret: 5 })
  })
})
