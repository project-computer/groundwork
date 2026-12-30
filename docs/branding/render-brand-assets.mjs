import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * Renders the VetCare mascot into every app icon and the layers check sheet.
 *
 *   node docs/branding/render-brand-assets.mjs
 *
 * Source files (docs/branding/):
 *   vetcare-mascot.svg            full icon (bg halo + mascot), markers split bg/mark
 *   vetcare-mascot-monochrome.svg white silhouette with transparent cut-outs
 *
 * Outputs:
 *   apps/web/public/*             favicon (+ .ico), apple-touch, PWA icons, maskable
 *   apps/mobile/assets/*          app icon, Android adaptive layers, favicon, splash
 *   docs/branding/vetcare-layers-check.png   review sheet (circle / squircle / mono)
 *
 * The script borrows the Playwright Chromium that @vetcare/web already installs.
 */

const here = path.dirname(fileURLToPath(import.meta.url))
const repo = path.resolve(here, '../..')
const webPublic = path.join(repo, 'apps/web/public')
const mobileAssets = path.join(repo, 'apps/mobile/assets')

const requireFromWeb = createRequire(path.join(repo, 'apps/web/package.json'))
const { chromium } = requireFromWeb('playwright')

const source = (name) => readFileSync(path.join(here, name), 'utf8')
const between = (text, start, end) => text.slice(text.indexOf(start) + start.length, text.indexOf(end)).trim()

const master = source('vetcare-mascot.svg')
const bg = between(master, '<!-- bg:start -->', '<!-- bg:end -->')
const mark = between(master, '<!-- mark:start -->', '<!-- mark:end -->')
const monochromeInner = source('vetcare-mascot-monochrome.svg')
  .replace(/^[\s\S]*?<svg[^>]*>/, '')
  .replace(/<\/svg>\s*$/, '')

// The mascot's visual centre sits a little below the canvas centre (the cap is
// on top, the stethoscope below); scaling around it keeps safe zones balanced.
const MARK_CENTRE_Y = 575
const scaled = (inner, scale) => `<g transform="translate(512 512) scale(${scale}) translate(-512 -${MARK_CENTRE_Y})">${inner}</g>`
const svgDoc = (body, size = 1024) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="${size}" height="${size}">${body}</svg>`

const full = svgDoc(`${bg}${mark}`)
const maskable = svgDoc(`${bg}${scaled(mark, 0.8)}`)
const foreground = svgDoc(scaled(mark, 0.76))
const splash = svgDoc(scaled(mark, 0.86))
const monoForeground = svgDoc(scaled(monochromeInner, 0.76))
const solidBackground = svgDoc('<rect width="1024" height="1024" fill="#12241B"/>')

// Browser favicon: the full icon clipped to the rounded square (rx 240/1024 = 15/64).
const faviconSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="64" height="64">
  <defs><clipPath id="vc-r"><rect width="1024" height="1024" rx="240"/></clipPath></defs>
  <g clip-path="url(#vc-r)">
${bg}
${mark}
  </g>
</svg>
`

const icoFromPngs = (entries) => {
  const header = Buffer.alloc(6)
  header.writeUInt16LE(0, 0)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(entries.length, 4)
  const directory = Buffer.alloc(16 * entries.length)
  let offset = 6 + directory.length
  entries.forEach(({ size, png }, index) => {
    const at = index * 16
    directory.writeUInt8(size >= 256 ? 0 : size, at)
    directory.writeUInt8(size >= 256 ? 0 : size, at + 1)
    directory.writeUInt8(0, at + 2)
    directory.writeUInt8(0, at + 3)
    directory.writeUInt16LE(1, at + 4)
    directory.writeUInt16LE(32, at + 6)
    directory.writeUInt32LE(png.length, at + 8)
    directory.writeUInt32LE(offset, at + 12)
    offset += png.length
  })
  return Buffer.concat([header, directory, ...entries.map((entry) => entry.png)])
}

const browser = await chromium.launch()
const page = await browser.newPage({ deviceScaleFactor: 1 })

const renderPng = async (svg, size) => {
  await page.setViewportSize({ width: size, height: size })
  await page.setContent(
    `<!doctype html><html><head><style>html,body{margin:0;padding:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style></head><body>${svg}</body></html>`,
  )
  return page.screenshot({ type: 'png', omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } })
}

const writePng = async (dir, name, svg, size) => {
  mkdirSync(dir, { recursive: true })
  writeFileSync(path.join(dir, name), await renderPng(svg, size))
}

// --- Web icons -----------------------------------------------------------------
writeFileSync(path.join(webPublic, 'favicon.svg'), faviconSvg)
await writePng(webPublic, 'favicon-32x32.png', faviconSvg, 32)
await writePng(webPublic, 'favicon-64x64.png', faviconSvg, 64)
writeFileSync(
  path.join(webPublic, 'favicon.ico'),
  icoFromPngs(await Promise.all([16, 32, 48].map(async (size) => ({ size, png: await renderPng(faviconSvg, size) })))),
)
await writePng(webPublic, 'apple-touch-icon.png', full, 180)
await writePng(webPublic, 'icon.png', full, 512)
await writePng(webPublic, 'pwa-192x192.png', full, 192)
await writePng(webPublic, 'pwa-512x512.png', full, 512)
await writePng(webPublic, 'pwa-maskable-512x512.png', maskable, 512)

// --- Mobile icons --------------------------------------------------------------
await writePng(mobileAssets, 'icon.png', full, 1024)
await writePng(mobileAssets, 'android-icon-background.png', solidBackground, 1024)
await writePng(mobileAssets, 'android-icon-foreground.png', foreground, 1024)
await writePng(mobileAssets, 'android-icon-monochrome.png', monoForeground, 1024)
await writePng(mobileAssets, 'favicon.png', faviconSvg, 48)
await writePng(mobileAssets, 'splash-icon.png', splash, 1024)

// --- Review sheet: circle mask, squircle mask, monochrome on dark ----------------
const monoRow = [
  { size: 145, radius: 34 },
  { size: 82, radius: 20 },
  { size: 48, radius: 12 },
]
const sheetHtml = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { width: 980px; height: 560px; background: #F4F2EC; color: #1D1B18; font-family: 'Segoe UI', 'LINE Seed Sans TH', Arial, sans-serif; }
  .sheet { display: flex; align-items: flex-start; gap: 34px; padding: 26px 34px 0 64px; }
  .col { display: flex; flex-direction: column; align-items: center; }
  .label { font-size: 15px; font-weight: 700; letter-spacing: 0.01em; margin-bottom: 30px; white-space: nowrap; }
  .big { width: 266px; height: 266px; overflow: hidden; }
  .round { border-radius: 50%; }
  .squircle { border-radius: 23%; }
  .big svg { width: 100%; height: 100%; display: block; }
  .mono { padding-top: 56px; }
  .mono .label { margin-bottom: 28px; }
  .mono-row { display: flex; align-items: flex-end; gap: 9px; }
  .mono-box { background: #1D1B18; overflow: hidden; }
  .mono-box svg { width: 100%; height: 100%; display: block; }
</style>
</head>
<body>
  <div class="sheet">
    <div class="col">
      <div class="label">ADAPTIVE · circle mask</div>
      <div class="big round">${full}</div>
    </div>
    <div class="col">
      <div class="label">ADAPTIVE · squircle mask</div>
      <div class="big squircle">${full}</div>
    </div>
    <div class="col mono">
      <div class="label">MONOCHROME · on dark</div>
      <div class="mono-row">
        ${monoRow
          .map(
            ({ size, radius }) =>
              `<div class="mono-box" style="width:${size}px;height:${size}px;border-radius:${radius}px">${monoForeground}</div>`,
          )
          .join('')}
      </div>
    </div>
  </div>
</body>
</html>`

const sheetWidth = 980
const sheetHeight = 560
await page.setViewportSize({ width: sheetWidth, height: sheetHeight })
await page.setContent(sheetHtml)
await page.evaluate(() => document.fonts.ready)
await page.screenshot({
  path: path.join(here, 'vetcare-layers-check.png'),
  clip: { x: 0, y: 0, width: sheetWidth, height: sheetHeight },
})

await browser.close()
console.log('Rendered VetCare mascot assets: web icons, mobile icons and docs/branding/vetcare-layers-check.png')
