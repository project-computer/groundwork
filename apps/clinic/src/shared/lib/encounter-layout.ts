/**
 * Per-device encounter presentation preference (boxed panels vs. one inline
 * sheet). Cosmetic UI state, not clinic data, so it stays out of the clinic
 * document and lives beside the other device preferences (theme, locale).
 */
export type EncounterLayout = 'boxed' | 'sheet'

const LAYOUT_KEY = 'vetcare:encounter-layout:v1'

export const readEncounterLayout = (): EncounterLayout => {
  try {
    return localStorage.getItem(LAYOUT_KEY) === 'sheet' ? 'sheet' : 'boxed'
  } catch {
    // Storage can be blocked (private mode); fall back to the boxed layout.
    return 'boxed'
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
