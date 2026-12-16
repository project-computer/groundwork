export type EncounterLayout = 'split' | 'single'

const LAYOUT_KEY = 'vetcare:encounter-layout:v2'
const DEFAULT_ENCOUNTER_LAYOUT: EncounterLayout = 'split'

const isEncounterLayout = (value: string | null): value is EncounterLayout => value === 'split' || value === 'single'

export const readEncounterLayout = (): EncounterLayout => {
  try {
    const stored = localStorage.getItem(LAYOUT_KEY)
    return isEncounterLayout(stored) ? stored : DEFAULT_ENCOUNTER_LAYOUT
  } catch {
    return DEFAULT_ENCOUNTER_LAYOUT
  }
}

export const saveEncounterLayout = (layout: EncounterLayout) => {
  try {
    localStorage.setItem(LAYOUT_KEY, layout)
  } catch {}
}
