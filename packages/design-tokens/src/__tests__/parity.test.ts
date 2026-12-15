import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { cssVarName, darkTokens, lightTokens } from '../index'

/**
 * Parity test (Phase 1 T1.3): the web stylesheet's generated CSS variables
 * must equal this package's values, token for token. Both derive from
 * contracts/design/tokens.json (codegen for CSS, this package for TS/RN);
 * a token change edits that one file and regenerates (`make generate`).
 */

const cssPath = resolve(process.cwd(), '../../apps/desktop/src/shared/styles/tokens.generated.css')
const css = readFileSync(cssPath, 'utf8')

const blockVars = (selector: string): Map<string, string> => {
  const start = css.indexOf(`${selector} {`)
  expect(start, `missing ${selector} block`).toBeGreaterThanOrEqual(0)
  const end = css.indexOf('\n}', start)
  const vars = new Map<string, string>()
  for (const line of css.slice(start, end).split('\n')) {
    const match = line.trim().match(/^(--[\w-]+):\s*(.+);$/)
    if (match) vars.set(match[1], match[2])
  }
  return vars
}

describe('design tokens parity with generated web CSS', () => {
  it('every light token matches its :root CSS variable', () => {
    const root = blockVars(':root')
    for (const [key, value] of Object.entries(lightTokens)) {
      expect(root.get(cssVarName(key)), `${key} (${cssVarName(key)})`).toBe(value)
    }
    expect(root.size).toBe(Object.keys(lightTokens).length)
  })

  it('darkTokens resolves light values overridden by the .dark block', () => {
    const dark = blockVars('.dark')
    for (const [key, value] of Object.entries(dark)) {
      const tokenKey = (Object.keys(lightTokens) as (keyof typeof lightTokens)[]).find((k) => cssVarName(k) === key)
      expect(tokenKey, `unknown dark var ${key}`).toBeDefined()
      expect(darkTokens[tokenKey as keyof typeof lightTokens]).toBe(value)
    }
    // Untouched-by-dark tokens keep their light value in the merged view.
    for (const [key, value] of Object.entries(lightTokens)) {
      if (!dark.has(cssVarName(key))) expect(darkTokens[key]).toBe(value)
    }
  })

  it('cssVarName mirrors the codegen kebab rule (chart1 → --chart-1)', () => {
    expect(cssVarName('chart1')).toBe('--chart-1')
    expect(cssVarName('cardForeground')).toBe('--card-foreground')
    expect(cssVarName('background')).toBe('--background')
  })
})
