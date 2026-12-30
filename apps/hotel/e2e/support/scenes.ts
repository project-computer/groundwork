import { mkdirSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, type Page } from '@playwright/test'

/** Captures a reviewable hotel scene into docs/screenshots/hotel/. */
export const captureHotelScene = async (
  page: Page,
  name: string,
  options: { fullPage?: boolean } = {},
) => {
  const file = fileURLToPath(new URL(`../../../../docs/screenshots/hotel/${name}.png`, import.meta.url))
  mkdirSync(fileURLToPath(new URL('../../../../docs/screenshots/hotel/', import.meta.url)), { recursive: true })
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(200)
  await page.screenshot({ path: file, fullPage: options.fullPage ?? true, animations: 'disabled' })
  expect(statSync(file).size).toBeGreaterThan(8_000)
  return file
}
