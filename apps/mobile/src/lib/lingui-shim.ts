/**
 * Jest-only shim for @lingui/core (its ESM-only build trips the jest-expo
 * preset — Phase 0 spike T0.3). Implements just the setupI18n surface this
 * app uses, over the real compiled catalogs. Metro bundles the real pkg.
 */
type Messages = Record<string, string[]>

export const setupI18n = ({ locale, messages }: { locale: string; messages: Record<string, Messages> }) => {
  let active = locale
  const lookup = (id: string): string | undefined => messages[active]?.[id]?.[0] ?? messages.en?.[id]?.[0]
  return {
    activate: (next: string): void => {
      active = next
    },
    _: (descriptorOrId: { id: string; message?: string } | string, values?: Record<string, unknown>): string => {
      const id = typeof descriptorOrId === 'string' ? descriptorOrId : descriptorOrId.id
      const fallback = typeof descriptorOrId === 'string' ? undefined : descriptorOrId.message
      const text = lookup(id) ?? fallback ?? id
      return values ? text.replace(/\{(\w+)\}/g, (_m, key: string) => String(values[key] ?? `{${key}}`)) : text
    },
  }
}
