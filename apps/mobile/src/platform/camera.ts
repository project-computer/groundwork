import { Camera } from 'expo-camera'
import * as ImageManipulator from 'expo-image-manipulator'
import * as ImagePicker from 'expo-image-picker'
import { PHOTO_JPEG_QUALITY, scaledPhotoSize } from '@groundwork/clinic-core'
import type { PhotoCandidate, PhotoSourcePort } from '../store/mobile-store'
import { base64ToBytes } from './base64'

// Only mobile layer importing expo-camera/image-picker/manipulator (ADR-0044).

const toCandidate = async (uri: string, width: number, height: number): Promise<PhotoCandidate> => {
  const scaled = scaledPhotoSize(width, height)
  const manipulated = await ImageManipulator.manipulateAsync(uri, [{ resize: scaled }], {
    compress: PHOTO_JPEG_QUALITY,
    format: ImageManipulator.SaveFormat.JPEG,
    base64: true,
  })
  if (!manipulated.base64) throw new Error('Could not process the photo.')
  return {
    uri: manipulated.uri,
    bytes: base64ToBytes(manipulated.base64),
    mime: 'image/jpeg',
    width: manipulated.width,
    height: manipulated.height,
  }
}

export const expoPhotoSource: PhotoSourcePort = {
  capturePhoto: async () => {
    const permission = await Camera.requestCameraPermissionsAsync()
    if (!permission.granted) return { status: 'denied', source: 'camera' }
    const result = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 1 })
    const asset = result.canceled ? undefined : result.assets?.[0]
    if (!asset) return { status: 'cancelled' }
    return { status: 'captured', candidate: await toCandidate(asset.uri, asset.width, asset.height) }
  },
  pickPhoto: async () => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync()
    if (!permission.granted) return { status: 'denied', source: 'library' }
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 })
    const asset = result.canceled ? undefined : result.assets?.[0]
    if (!asset) return { status: 'cancelled' }
    return { status: 'captured', candidate: await toCandidate(asset.uri, asset.width, asset.height) }
  },
}
