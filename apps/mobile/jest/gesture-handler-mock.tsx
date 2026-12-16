import type { ReactNode } from 'react'
import { View, type StyleProp, type ViewStyle } from 'react-native'

export const GestureHandlerRootView = ({ children, style }: { children?: ReactNode; style?: StyleProp<ViewStyle> }) => (
  <View style={style}>{children}</View>
)

export const GestureDetector = ({ children }: { children?: ReactNode }) => <>{children}</>

export const usePanGesture = (_config?: Record<string, unknown>): Record<string, never> => ({})
