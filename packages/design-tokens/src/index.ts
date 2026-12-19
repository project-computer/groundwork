/**
 * Typed mirror of `tokens.json` (the canonical source) for non-CSS platforms.
 * `tokens.css` exposes the same values as CSS custom properties for the web.
 */

export type ThemeName = 'light' | 'dark'

export type Palette = {
  background: string
  foreground: string
  card: string
  cardForeground: string
  popover: string
  popoverForeground: string
  primary: string
  primaryForeground: string
  primaryHover: string
  primaryActive: string
  secondary: string
  secondaryForeground: string
  muted: string
  mutedForeground: string
  faint: string
  accent: string
  accentForeground: string
  destructive: string
  warning: string
  warningForeground: string
  border: string
  input: string
  inputBorder: string
  ring: string
  amber: string
  amberSoft: string
  violet: string
  violetSoft: string
  blue: string
  blueSoft: string
}

export const light: Palette = {
  background: '#f7f8f7',
  foreground: '#26332b',
  card: '#ffffff',
  cardForeground: '#26332b',
  popover: '#ffffff',
  popoverForeground: '#26332b',
  primary: '#55785a',
  primaryForeground: '#ffffff',
  primaryHover: '#4a6b50',
  primaryActive: '#3f5e45',
  secondary: '#f0f2f0',
  secondaryForeground: '#26332b',
  muted: '#f0f2f0',
  mutedForeground: '#69736c',
  faint: '#6a746d',
  accent: '#edf4ed',
  accentForeground: '#33503a',
  destructive: '#a84a4a',
  warning: '#9c6a24',
  warningForeground: '#3d2f15',
  border: '#e5e9e5',
  input: '#e5e9e5',
  inputBorder: '#75806f',
  ring: '#668a6b',
  amber: '#c18b45',
  amberSoft: '#f6ebdd',
  violet: '#8b84b8',
  violetSoft: '#eeedf6',
  blue: '#6d8fa6',
  blueSoft: '#e7eff4',
}

export const dark: Palette = {
  background: '#101310',
  foreground: '#eef3ee',
  card: '#171c18',
  cardForeground: '#eef3ee',
  popover: '#1d241e',
  popoverForeground: '#eef3ee',
  primary: '#55785a',
  primaryForeground: '#ffffff',
  primaryHover: '#4a6b50',
  primaryActive: '#3f5e45',
  secondary: '#1d241e',
  secondaryForeground: '#eef3ee',
  muted: '#1c231d',
  mutedForeground: '#a0aaa1',
  faint: '#7b867d',
  accent: '#203124',
  accentForeground: '#cfe6d0',
  destructive: '#ce8080',
  warning: '#cfa05f',
  warningForeground: '#f0e2cb',
  border: '#2a332c',
  input: '#2a332c',
  inputBorder: '#5f6b61',
  ring: '#a5d6a7',
  amber: '#cfa05f',
  amberSoft: '#2b2417',
  violet: '#a49ecb',
  violetSoft: '#242238',
  blue: '#8fb0c4',
  blueSoft: '#1a242e',
}

export const palettes: Record<ThemeName, Palette> = { light, dark }

export const radius = '0.25rem'

export const fontFamily =
  '"LINE Seed Sans TH", "Noto Sans Thai", ui-sans-serif, system-ui, sans-serif'

export const bodySizePx = 13

export const bodyLineHeightPx = 19
