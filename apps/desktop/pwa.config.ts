import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { Plugin } from 'vite'
import { buildServiceWorkerSource } from './src/shared/lib/pwa'

const rootFile = (path: string) => fileURLToPath(new URL(path, import.meta.url))

const publicShellFiles = (): string[] =>
  readdirSync(rootFile('./public'))
    .filter((file) => file !== '_redirects' && !file.startsWith('.'))
    .toSorted()

export const clinicPwa = (): Plugin => ({
  name: 'vetcare:pwa',
  apply: 'build',
  generateBundle(_options, bundle) {
    const entries = Object.values(bundle).toSorted((left, right) =>
      left.fileName.localeCompare(right.fileName),
    )
    const publicFiles = publicShellFiles()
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
