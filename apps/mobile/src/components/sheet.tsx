import type { ReactNode } from 'react'
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native'
import { useTheme } from './theme'

export interface SheetProps {
  visible: boolean
  onClose: () => void
  title?: string
  children: ReactNode
}

/** Bottom sheet shell on RN Modal (T2.2: a sheet library only if this
 * proves insufficient — avoid-library rule). Backdrop tap closes. */
export const Sheet = ({ visible, onClose, title, children }: SheetProps) => {
  const theme = useTheme()
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close">
        <View style={[styles.card, { backgroundColor: theme.card }]} onStartShouldSetResponder={() => true}>
          {title ? <Text style={[styles.title, { color: theme.foreground }]}>{title}</Text> : null}
          {children}
        </View>
      </Pressable>
    </Modal>
  )
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
  card: { borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20, gap: 12 },
  title: { fontSize: 18, fontWeight: '700' },
})
