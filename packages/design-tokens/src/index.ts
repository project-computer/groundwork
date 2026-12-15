/**
 * @groundwork/design-tokens (ADR-0039/0041): the token *values* every
 * platform consumes, typed for TS/RN. The single source stays
 * contracts/design/tokens.json — tools/vetcare-codegen derives the web CSS
 * variables (apps/desktop tokens.generated.css) and the native Android/iOS
 * tokens from the same file, and the parity test in __tests__ pins this
 * package to that generated CSS. Edit tokens.json, never values here.
 */
import tokens from '../../../contracts/design/tokens.json'

/** Font tokens (family, fallbacks, body size/leading). */
export const font = tokens.font

/** Corner-radius tokens. */
export const radius = tokens.radius

/** Light-theme token values, keyed by camelCase token name. */
export const lightTokens = tokens.light

export type TokenKey = keyof typeof lightTokens

/** Dark theme resolved the way CSS cascading resolves it: every light
 * value, overridden by the literals the dark block actually changes. */
export const darkTokens: Record<TokenKey, string> = { ...tokens.light, ...tokens.dark }

/**
 * camelCase token name → CSS custom property name. Mirrors the codegen's
 * kebab-case rule exactly (tools/vetcare-codegen `kebab`): an uppercase
 * letter becomes `-x`, and a digit right after a letter becomes `-d`
 * (chart1 → --chart-1).
 */
export const cssVarName = (key: string): string => {
  let out = ''
  let prevAlpha = false
  for (const ch of key) {
    if (ch >= 'A' && ch <= 'Z') {
      out += `-${ch.toLowerCase()}`
      prevAlpha = true
    } else if (ch >= '0' && ch <= '9' && prevAlpha) {
      out += `-${ch}`
      prevAlpha = false
    } else {
      out += ch
      prevAlpha = (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z')
    }
  }
  return `--${out}`
}
