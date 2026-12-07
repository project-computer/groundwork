/**
 * Per-device encounter presentation preference: split section panels or one
 * continuous document. Cosmetic UI state, not clinic data, so it stays out of
 * the clinic document and lives beside the other device preferences
 * (theme, locale).
 */
export type EncounterLayout = 'split' | 'single'

const LAYOUT_KEY = 'vetcare:encounter-layout:v2'

const isEncounterLayout = (value: string | null): value is EncounterLayout => value === 'split' || value === 'single'

export const readEncounterLayout = (): EncounterLayout => {
  try {
    const stored = localStorage.getItem(LAYOUT_KEY)
    return isEncounterLayout(stored) ? stored : 'split'
  } catch {
    // Storage can be blocked (private mode); fall back to the split layout.
    return 'split'
  }
}

export const saveEncounterLayout = (layout: EncounterLayout) => {
  try {
    localStorage.setItem(LAYOUT_KEY, layout)
  } catch {
    // The preference is cosmetic — a blocked storage API must not break the
    // encounter.
  }
}
