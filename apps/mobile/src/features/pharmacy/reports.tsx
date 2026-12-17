import { useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { formatMoney, shiftDays, stockValueMinor, todayKey, type PharmacyState } from '@groundwork/clinic-core'
import { SegmentedControl } from '../../components/segmented-control'
import { useTheme } from '../../components/theme'
import { translate } from '../../lib/i18n'

type Period = 'today' | '7d' | '30d' | 'all'

/** Local day of a UTC ISO timestamp (the period bounds come from todayKey). */
const localDayKey = (iso: string): string => {
  const instant = Date.parse(iso)
  if (Number.isNaN(instant)) return iso.slice(0, 10)
  const date = new Date(instant)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

const periodStart = (period: Period): string | null => {
  if (period === 'all') return null
  if (period === 'today') return todayKey()
  return shiftDays(todayKey(), period === '7d' ? -6 : -29)
}

export interface ReportsProps {
  data: PharmacyState
}

/** Period figures derived from the ledger, mirroring the web reports panel. */
export const Reports = ({ data }: ReportsProps) => {
  const theme = useTheme()
  const [period, setPeriod] = useState<Period>('30d')
  const start = periodStart(period)
  const inPeriod = (iso: string): boolean => start === null || localDayKey(iso) >= start

  const paidSales = data.sales.filter((sale) => sale.status === 'paid' && inPeriod(sale.createdAt))
  const revenueMinor = paidSales.reduce((total, sale) => total + sale.totalMinor, 0)
  const refundsMinor = data.refunds.filter((refund) => inPeriod(refund.refundedAt)).reduce((total, refund) => total + refund.amountMinor, 0)
  const purchasesMinor = data.purchases.filter((purchase) => inPeriod(purchase.receivedAt)).reduce((total, purchase) => total + purchase.totalMinor, 0)
  const dispensingCount = data.dispensings.filter((dispensing) => inPeriod(dispensing.dispensedAt)).length
  const averageMinor = paidSales.length === 0 ? 0 : Math.round(revenueMinor / paidSales.length)

  const sold = new Map<string, { name: string; quantity: number }>()
  for (const sale of paidSales) {
    for (const line of sale.lines) {
      if (!line.productId) continue
      const entry = sold.get(line.productId) ?? { name: line.description, quantity: 0 }
      entry.quantity += line.quantity
      sold.set(line.productId, entry)
    }
  }
  const topProducts = [...sold.values()].toSorted((a, b) => b.quantity - a.quantity).slice(0, 6)

  const stat = (label: string, value: string, testID?: string): React.ReactNode => (
    <View key={label} style={styles.stat}>
      <Text style={[styles.statValue, { color: theme.foreground }]} testID={testID}>
        {value}
      </Text>
      <Text style={[styles.statLabel, { color: theme.mutedForeground }]}>{label}</Text>
    </View>
  )

  return (
    <View style={styles.root}>
      <SegmentedControl<Period>
        testID="report-period"
        options={[
          { label: translate('Today'), value: 'today' },
          { label: translate('7 days'), value: '7d' },
          { label: translate('30 days'), value: '30d' },
          { label: translate('All'), value: 'all' },
        ]}
        value={period}
        onChange={setPeriod}
      />
      <View style={styles.stats}>
        {stat(translate('Revenue'), formatMoney(revenueMinor, data.pharmacy.currency), 'report-revenue')}
        {stat(translate('Refunded'), formatMoney(refundsMinor, data.pharmacy.currency), 'report-refunds')}
        {stat(translate('Purchases'), formatMoney(purchasesMinor, data.pharmacy.currency), 'report-purchases')}
        {stat(translate('Stock value at cost'), formatMoney(stockValueMinor(data), data.pharmacy.currency), 'report-stock-value')}
        {stat(translate('Average bill'), formatMoney(averageMinor, data.pharmacy.currency), 'report-average')}
        {stat(translate('Dispensing records'), String(dispensingCount), 'report-dispensings')}
      </View>

      <Text style={[styles.section, { color: theme.foreground }]} accessibilityRole="header">
        {translate('Top products')}
      </Text>
      <Text style={[styles.hint, { color: theme.mutedForeground }]}>{translate('By quantity sold in the selected period.')}</Text>
      {topProducts.length === 0 ? (
        <Text style={[styles.hint, { color: theme.mutedForeground }]}>{translate('No sales in this period.')}</Text>
      ) : (
        topProducts.map((product) => (
          <View key={product.name} style={styles.row}>
            <Text style={[styles.rowLabel, { color: theme.foreground }]}>{product.name}</Text>
            <Text style={[styles.rowValue, { color: theme.foreground }]}>{product.quantity}</Text>
          </View>
        ))
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  root: { gap: 10 },
  stats: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  stat: { minWidth: '45%', flexGrow: 1, gap: 2 },
  statValue: { fontSize: 18, fontWeight: '700' },
  statLabel: { fontSize: 13 },
  section: { fontSize: 16, fontWeight: '600', marginTop: 6 },
  hint: { fontSize: 13 },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  rowLabel: { fontSize: 14, flexShrink: 1 },
  rowValue: { fontSize: 14, fontWeight: '600' },
})
