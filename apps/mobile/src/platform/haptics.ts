import * as Haptics from 'expo-haptics'
import type { HapticsPort } from '../store/mobile-store'

export const expoHaptics: HapticsPort = {
  confirm: () => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
  },
  destructive: () => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning)
  },
}
