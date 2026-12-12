import { Trans } from '@lingui/react/macro'
import { expiresWithin, isExpired, stockLevel } from '@/shared/domain/pharmacy'
import type { RegulatoryClassification } from '@/shared/domain/pharmacy-document'
import { formatExpiry, regulatoryLabel } from '@/shared/lib/format'
import { Pill } from '@/shared/ui/patterns/fields'

/** Shared pharmacy status pills so every surface reads the same state alike. */

export const StockPill = ({ available, minimumStock }: { available: number; minimumStock: number }) => {
  const level = stockLevel(available, minimumStock)
  if (level === 'out') {
    return (
      <Pill tone="bad" dot>
        <Trans>Out of stock</Trans>
      </Pill>
    )
  }
  if (level === 'low') {
    return (
      <Pill tone="warn" dot>
        <Trans>Low stock</Trans>
      </Pill>
    )
  }
  return (
    <Pill tone="ok" dot>
      <Trans>In stock</Trans>
    </Pill>
  )
}

export const RegulatoryPill = ({ value }: { value: RegulatoryClassification }) => (
  <Pill tone={value === 'unclassified' ? 'warn' : value === 'controlled' ? 'bad' : 'muted'}>{regulatoryLabel[value]}</Pill>
)

/** Expiry text that turns into a warning pill near the month and a bad one after it. */
export const ExpiryText = ({ expiry, today }: { expiry?: string; today: string }) => {
  if (!expiry) return <span>—</span>
  if (isExpired(expiry, today)) {
    return (
      <Pill tone="bad" dot>
        {formatExpiry(expiry)}
      </Pill>
    )
  }
  if (expiresWithin(expiry, today, 3)) {
    return (
      <Pill tone="warn" dot>
        {formatExpiry(expiry)}
      </Pill>
    )
  }
  return <span>{formatExpiry(expiry)}</span>
}
