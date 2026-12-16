export const screenshotThemes = ['light', 'dark'] as const
export type ScreenshotTheme = (typeof screenshotThemes)[number]

/** Runs `run` in the given theme, always restoring light afterwards. */
export const withScreenshotTheme = async (theme: ScreenshotTheme, run: () => Promise<void>): Promise<void> => {
  if (theme === 'dark') document.documentElement.classList.add('dark')
  try {
    await run()
  } finally {
    document.documentElement.classList.remove('dark')
  }
}
