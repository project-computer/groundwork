import { useColorScheme } from 'react-native'
import { darkTokens, lightTokens } from '@groundwork/design-tokens'

/**
 * RN theme from @groundwork/design-tokens (ADR-0041): token-level parity
 * with web, not pixel parity. Only literal color tokens map to RN styles;
 * web-only alias values (`var(--x)`) fall back to their literal base token.
 */

export interface ThemeColors {
  background: string
  foreground: string
  card: string
  border: string
  inputBorder: string
  primary: string
  primaryForeground: string
  muted: string
  mutedForeground: string
  accent: string
  accentForeground: string
  destructive: string
  ring: string
}

const literal = (value: string, fallback: string): string =>
  value.startsWith('#') || value.startsWith('rgb') ? value : fallback

export const resolveTheme = (scheme: 'light' | 'dark'): ThemeColors => {
  const tokens = scheme === 'dark' ? darkTokens : lightTokens
  return {
    background: literal(tokens.background, '#ffffff'),
    foreground: literal(tokens.foreground, '#111111'),
    card: literal(tokens.card, '#ffffff'),
    border: literal(tokens.border, '#dddddd'),
    inputBorder: literal(tokens.inputBorder, '#999999'),
    primary: literal(tokens.primary, '#55785a'),
    primaryForeground: literal(tokens.primaryForeground, '#ffffff'),
    muted: literal(tokens.muted, '#f0f2f0'),
    mutedForeground: literal(tokens.mutedForeground, '#666666'),
    accent: literal(tokens.accent, '#edf4ed'),
    accentForeground: literal(tokens.accentForeground, '#33503a'),
    destructive: literal(tokens.destructive, '#a84a4a'),
    ring: literal(tokens.ring, '#668a6b'),
  }
}

export const useTheme = (): ThemeColors => resolveTheme(useColorScheme() === 'dark' ? 'dark' : 'light')
