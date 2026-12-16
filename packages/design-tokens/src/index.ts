import tokens from '../../../contracts/design/tokens.json'

export const font = tokens.font

export const radius = tokens.radius

export const lightTokens = tokens.light

export type TokenKey = keyof typeof lightTokens

export const darkTokens: Record<TokenKey, string> = { ...tokens.light, ...tokens.dark }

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
