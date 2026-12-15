import type { Refund, Sale } from './pharmacy-document'

/**
 * Sale and payment maths. A sale's money is always the sum of its recorded
 * lines and payments; statuses are derived from those records, never stored
 * twice. Integer minor units throughout (ADR 0005).
 */

export const saleSubtotalMinor = (sale: Sale): number => sale.lines.reduce((total, line) => total + Math.round(line.quantity * line.unitPriceMinor), 0)

export const salePaidMinor = (sale: Sale): number => sale.payments.filter((payment) => payment.status === 'confirmed').reduce((total, payment) => total + payment.amountMinor, 0)

export const saleRefundedMinor = (refunds: Refund[], saleId: string): number => refunds.filter((refund) => refund.saleId === saleId).reduce((total, refund) => total + refund.amountMinor, 0)

export const saleOutstandingMinor = (sale: Sale, refunds: Refund[]): number => Math.max(0, sale.totalMinor - salePaidMinor(sale) + saleRefundedMinor(refunds, sale.id))

export type PaymentStatus = 'unpaid' | 'partial' | 'paid' | 'refunded'

/** What the money says, kept separate from the bill's own status. */
export const salePaymentStatus = (sale: Sale, refunds: Refund[]): PaymentStatus => {
  const paid = salePaidMinor(sale)
  const refunded = saleRefundedMinor(refunds, sale.id)
  if (refunded > 0 && refunded >= paid) return 'refunded'
  if (paid <= 0) return 'unpaid'
  if (paid < sale.totalMinor) return 'partial'
  return 'paid'
}

/** `SL-<year>-<sequence>`, sequenced per year like the MRN. */
export const nextSaleNumber = (sales: Sale[], year = new Date().getFullYear()): string => {
  const prefix = `SL-${year}-`
  const max = sales.reduce((sequence, sale) => {
    if (!sale.number.startsWith(prefix)) return sequence
    const tail = Number(sale.number.slice(prefix.length))
    return Number.isFinite(tail) ? Math.max(sequence, tail) : sequence
  }, 0)
  return `${prefix}${String(max + 1).padStart(4, '0')}`
}
