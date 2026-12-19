import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

export const cn = (...inputs: ClassValue[]) => {
  return twMerge(clsx(inputs))
}

/**
 * True on desktop-class pointers. Used to gate `autoFocus` so a phone never
 * opens its keyboard unasked when a dialog mounts.
 */
export const prefersFinePointer = () => {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(pointer: fine)').matches
}
