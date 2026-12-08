import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { Plugin } from 'vite'
import { buildServiceWorkerSource } from './src/shared/lib/pwa'

const rootFile = (path: string) => fileURLToPath(new URL(path, import.meta.url))

/** Public files copied into dist and precached with the shell. */
const publicShellFiles = (): string[] =>
  readdirSync(rootFile('./public'))
    .filter((file) => file !== '_redirects' && !file.startsWith('.'))
    .toSorted()

/**
 * Emits `sw.js` for the web build: the whole shell is precached under a
 * content-derived build id, so a new deploy activates a new cache and deletes
 * the old one. The source itself lives in `src/shared/lib/pwa.ts` where it is
 * unit-tested.
 */
export const clinicPwa = (): Plugin => ({
  name: 'vetcare:pwa',
  apply: 'build',
  generateBundle(_options, bundle) {
    const entries = Object.values(bundle).toSorted((left, right) =>
      left.fileName.localeCompare(right.fileName),
    )
    const publicFiles = publicShellFiles()
    // index.html is not always part of the bundle object, but it is the
    // navigation fallback, so it is always precached.
    const shellUrls = [
      '/index.html',
      ...entries.map((entry) => `/${entry.fileName}`),
      ...publicFiles.map((file) => `/${file}`),
    ]

    const hash = createHash('sha256')
    for (const entry of entries) {
      hash.update(entry.fileName)
      hash.update(entry.type === 'chunk' ? entry.code : entry.source)
    }
    for (const file of publicFiles) {
      hash.update(file)
      hash.update(readFileSync(rootFile(`./public/${file}`)))
    }
    const buildId = hash.digest('hex').slice(0, 16)

    this.emitFile({
      type: 'asset',
      fileName: 'sw.js',
      source: buildServiceWorkerSource(buildId, shellUrls),
    })
  },
})
