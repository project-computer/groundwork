import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
// Compiled, not PO, so an uncompiled entry still fails here.
import { messages as enMessages } from '../../../../../contracts/locales/en.mjs'
import { messages as thMessages } from '../../../../../contracts/locales/th.mjs'

const mobileRoot = resolve(__dirname, '../../..')
const repoRoot = resolve(mobileRoot, '../..')
const scanRoots = [join(mobileRoot, 'app'), join(mobileRoot, 'src')]

// Tests exercise the fallback, so they aren't shipped strings.
const isSkippedPath = (path: string): boolean =>
  path.split(sep).includes('__tests__') || /\.test\.[tj]sx?$/.test(path)

const sourceFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return isSkippedPath(path) ? [] : sourceFiles(path)
    return entry.isFile() && /\.tsx?$/.test(entry.name) && !isSkippedPath(path) ? [path] : []
  })

const LITERAL_CALL = /translate\(\s*(['"`])((?:\\.|(?!\1)[^\\])*?)\1\s*[,)]/g
const INDIRECT_CALL = /translate\(\s*[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*|\[[^\]]+\])?\s*[,)]/g

const unescapeLiteral = (raw: string): string =>
  raw.replace(/\\(.)/gs, (_match, ch: string) =>
    ch === 'n' ? '\n' : ch === 't' ? '\t' : ch === 'r' ? '\r' : ch,
  )

interface ScanResult {
  literals: Map<string, string[]>
  indirect: string[]
  fileCount: number
}

const scanForTranslateCalls = (): ScanResult => {
  const literals = new Map<string, string[]>()
  const indirect: string[] = []
  const files = scanRoots.flatMap((root) => sourceFiles(root))
  for (const file of files) {
    const text = readFileSync(file, 'utf8')
    const location = (index: number): string =>
      `${relative(repoRoot, file)}:${text.slice(0, index).split('\n').length}`
    for (const match of text.matchAll(LITERAL_CALL)) {
      const raw = match[2]
      if (match[1] === '`' && raw.includes('${')) {
        indirect.push(location(match.index))
        continue
      }
      const source = unescapeLiteral(raw)
      const locations = literals.get(source) ?? []
      locations.push(location(match.index))
      literals.set(source, locations)
    }
    for (const match of text.matchAll(INDIRECT_CALL)) {
      indirect.push(`${location(match.index)}: ${match[0]}`)
    }
  }
  return { literals, indirect, fileCount: files.length }
}

type Catalog = Record<string, unknown>

const enCatalog = enMessages as Catalog
const thCatalog = thMessages as Catalog

// Compiled parts back to a source string: text stays, a lone placeholder
// part becomes `{name}`; plural/complex parts have no mobile source form.
const sourceText = (value: unknown): string | undefined => {
  if (!Array.isArray(value)) return undefined
  let source = ''
  for (const part of value) {
    if (typeof part === 'string') source += part
    else if (Array.isArray(part) && part.length === 1 && typeof part[0] === 'string') source += `{${part[0]}}`
    else return undefined
  }
  return source
}

const enIdBySource = new Map<string, string>()
for (const [id, value] of Object.entries(enCatalog)) {
  const source = sourceText(value)
  if (source !== undefined) enIdBySource.set(source, id)
}

// Empty th.po msgstr compiles to English, so equality means untranslated.
const thaiText = (source: string): string | undefined => {
  const id = enIdBySource.get(source)
  return id ? sourceText(thCatalog[id]) : undefined
}

describe('mobile i18n completeness', () => {
  const { literals, indirect, fileCount } = scanForTranslateCalls()

  it('scans the mobile app sources (guard is not vacuous)', () => {
    expect(fileCount).toBeGreaterThan(0)
    expect(literals.size).toBeGreaterThan(0)
  })

  it('every translate() literal exists in the English catalog', () => {
    const missing = [...literals.entries()]
      .filter(([source]) => !enIdBySource.has(source))
      .map(([source, locations]) => `${source} (${locations.join(', ')})`)
      .toSorted()
    expect(missing).toEqual([])
  })

  it('translate() takes an inline literal, never a variable or map lookup', () => {
    expect(indirect).toEqual([])
  })

  it('reports strings without a Thai translation as warnings (English fallback is by design)', () => {
    const untranslated = [...literals.keys()]
      .filter((source) => enIdBySource.has(source))
      .filter((source) => {
        const thai = thaiText(source)
        return thai === undefined || thai === source
      })
      .toSorted()
    if (untranslated.length > 0) {
      // oxlint-disable-next-line no-console -- Thai-coverage report
      console.warn(
        `mobile i18n: ${untranslated.length} string(s) have no Thai translation and fall back to English:\n` +
          untranslated.map((source) => `  - ${source}`).join('\n'),
      )
    }
    expect(literals.size).toBeGreaterThan(0)
  })
})
