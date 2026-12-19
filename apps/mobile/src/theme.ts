import {
  dark as darkPalette,
  light as lightPalette,
} from '@vetcare/design-tokens'
import { useColorScheme } from 'react-native'

export type Theme = {
  dark: boolean
  colors: {
    background: string
    card: string
    text: string
    muted: string
    primary: string
    danger: string
    warning: string
    border: string
  }
  spacing: { xs: number; sm: number; md: number; lg: number; xl: number }
}

const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24 }

const themeFor = (scheme: 'light' | 'dark'): Theme => {
  const palette = scheme === 'dark' ? darkPalette : lightPalette
  return {
    dark: scheme === 'dark',
    colors: {
      background: palette.background,
      card: palette.card,
      text: palette.foreground,
      muted: palette.mutedForeground,
      primary: palette.primary,
      danger: palette.destructive,
      warning: palette.warning,
      border: palette.border,
    },
    spacing,
  }
}

const lightTheme = themeFor('light')
const darkTheme = themeFor('dark')

export const useTheme = (): Theme =>
  useColorScheme() === 'dark' ? darkTheme : lightTheme
