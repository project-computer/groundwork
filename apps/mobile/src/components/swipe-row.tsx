import { useEffect, useMemo, useRef, type ReactNode } from 'react'
import { Animated, StyleSheet, Text, View } from 'react-native'
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler'

export interface SwipeAction {
  label: string
  backgroundColor: string
  foregroundColor: string
  onPress: () => void
}

export interface SwipeRowProps {
  /** Revealed by swiping right. */
  primary?: SwipeAction
  /** Revealed by swiping left. */
  secondary?: SwipeAction
  children: ReactNode
}

const REVEAL = 96
const TRIGGER = 72

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value))

/** Swipeable row shell (ADR-0041 Gesture Handler): horizontal pan reveals a
 * primary/secondary action past a threshold; the row springs back either way.
 * Buttons stay available separately — swipe is never the only path. */
export const SwipeRow = ({ primary, secondary, children }: SwipeRowProps) => {
  const translateX = useMemo(() => new Animated.Value(0), [])
  const primaryRef = useRef(primary)
  const secondaryRef = useRef(secondary)
  useEffect(() => {
    primaryRef.current = primary
    secondaryRef.current = secondary
  }, [primary, secondary])

  const gesture = usePanGesture({
    activeOffsetX: [-8, 8],
    failOffsetY: [-24, 24],
    onUpdate: (event) => {
      translateX.setValue(clamp(event.translationX, -REVEAL, REVEAL))
    },
    onDeactivate: (event) => {
      if (event.translationX > TRIGGER) primaryRef.current?.onPress()
      else if (event.translationX < -TRIGGER) secondaryRef.current?.onPress()
      Animated.spring(translateX, { toValue: 0, useNativeDriver: true }).start()
    },
  })

  if (!primary && !secondary) return <>{children}</>

  const primaryOpacity = translateX.interpolate({ inputRange: [24, REVEAL], outputRange: [0, 1], extrapolate: 'clamp' })
  const secondaryOpacity = translateX.interpolate({ inputRange: [-REVEAL, -24], outputRange: [1, 0], extrapolate: 'clamp' })

  return (
    <View style={styles.root}>
      {primary ? (
        <Animated.View
          style={[styles.underlay, styles.left, { backgroundColor: primary.backgroundColor, opacity: primaryOpacity }]}
        >
          <Text style={[styles.label, { color: primary.foregroundColor }]}>{primary.label}</Text>
        </Animated.View>
      ) : null}
      {secondary ? (
        <Animated.View
          style={[styles.underlay, styles.right, { backgroundColor: secondary.backgroundColor, opacity: secondaryOpacity }]}
        >
          <Text style={[styles.label, { color: secondary.foregroundColor }]}>{secondary.label}</Text>
        </Animated.View>
      ) : null}
      <GestureDetector gesture={gesture}>
        <Animated.View style={{ transform: [{ translateX }] }}>{children}</Animated.View>
      </GestureDetector>
    </View>
  )
}

const styles = StyleSheet.create({
  root: { position: 'relative' },
  underlay: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: REVEAL,
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  left: { left: 0, borderTopLeftRadius: 12, borderBottomLeftRadius: 12 },
  right: { right: 0, alignItems: 'flex-end', borderTopRightRadius: 12, borderBottomRightRadius: 12 },
  label: { fontSize: 13, fontWeight: '700' },
})
