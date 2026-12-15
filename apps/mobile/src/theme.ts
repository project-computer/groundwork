import { useColorScheme } from 'react-native'

// Token values mirror apps/desktop/src/shared/styles/tokens.generated.css
// (generated from apps/shared/design/tokens.json). Keep in sync via
// `make generate` outputs; this subset is what RN screens consume.
export const lightTokens = {
  background: '#f7f8f7',
  card: '#ffffff',
  text: '#26332b',
  muted: '#69736c',
  primary: '#55785a',
  border: '#e5e9e5',
}

export const darkTokens = {
  background: '#101310',
  card: '#171c18',
  text: '#eef3ee',
  muted: '#a0aaa1',
  primary: '#55785a',
  border: '#2a332c',
}

export interface Theme {
  background: string
  card: string
  text: string
  muted: string
  primary: string
  border: string
}

export const useTheme = (): Theme => (useColorScheme() === 'dark' ? darkTokens : lightTokens)
