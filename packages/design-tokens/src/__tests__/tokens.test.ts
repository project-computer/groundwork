import { describe, expect, it } from 'vitest'
import { dark, light, palettes, radius } from '../index'

const HEX = /^#[0-9a-f]{6}$/i

describe('design tokens', () => {
  it('has both themes with the same keys', () => {
    expect(Object.keys(palettes)).toEqual(['light', 'dark'])
    expect(Object.keys(light).sort()).toEqual(Object.keys(dark).sort())
  })

  it('uses hex colors everywhere and keeps the legacy radius', () => {
    for (const value of [...Object.values(light), ...Object.values(dark)]) {
      expect(value).toMatch(HEX)
    }
    expect(radius).toBe('0.25rem')
  })
})
