import { useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { productAvailable, type Dispensing, type PharmacyAction, type PharmacyPrescription, type PharmacyState } from '@groundwork/clinic-core'
import { formatDate, formatMoney, todayKey } from '@groundwork/clinic-core/lib/format'
import { Field } from '../../components/field'
import { ListRow } from '../../components/list-row'
import { Sheet } from '../../components/sheet'
import { useTheme } from '../../components/theme'
import { translate } from '../../lib/i18n'

export interface PrescriptionsProps {
  data: PharmacyState
  onDispatch: (action: PharmacyAction) => void
  /** The pharmacy store's last rejection, shown as guidance. */
  lastRejection?: { code: string; message: string } | null
}

const unbilled = (data: PharmacyState, prescriptionId: string): Dispensing[] =>
  data.dispensings.filter((row) => row.prescriptionId === prescriptionId && !row.saleId)

/** Prescription list with the dispense sheet (FEFO in the core) and the
 * clinical bill for an unbilled dispensing. */
export const Prescriptions = ({ data, onDispatch, lastRejection }: PrescriptionsProps) => {
  const theme = useTheme()
  const [detail, setDetail] = useState<PharmacyPrescription | null>(null)
  const [productByLine, setProductByLine] = useState<Record<string, string>>({})
  const [quantityByLine, setQuantityByLine] = useState<Record<string, string>>({})
  const [billAfter, setBillAfter] = useState(true)
  const today = todayKey()

  const open = (prescription: PharmacyPrescription): void => {
    setDetail(prescription)
    setProductByLine({})
    setQuantityByLine(Object.fromEntries(prescription.lines.map((line) => [line.id, line.quantity ?? '1'])))
    setBillAfter(true)
  }

  const dispense = (): void => {
    if (!detail) return
    const lines = detail.lines
      .filter((line) => productByLine[line.id] && Number(quantityByLine[line.id]) > 0)
      .map((line) => ({ productId: productByLine[line.id], quantity: Number(quantityByLine[line.id]), prescriptionLineId: line.id }))
    onDispatch({ type: 'dispensePrescription', prescriptionId: detail.id, lines, bill: billAfter })
    setProductByLine({})
  }

  return (
    <View style={styles.root}>
      {lastRejection ? (
        <Text style={[styles.rejection, { color: theme.destructive }]} accessibilityRole="alert" testID="prescriptions-rejection">
          {lastRejection.message}
        </Text>
      ) : null}
      {data.prescriptions.length === 0 ? (
        <Text style={[styles.body, { color: theme.mutedForeground }]}>{translate('No prescriptions yet.')}</Text>
      ) : (
        data.prescriptions.map((prescription) => (
          <ListRow
            key={prescription.id}
            testID={`prescription-row-${prescription.id}`}
            title={prescription.patientName}
            subtitle={`${formatDate(prescription.createdAt)} • ${prescription.lines.length} ${translate('items')}`}
            onPress={() => open(prescription)}
          />
        ))
      )}

      <Sheet visible={detail !== null} onClose={() => setDetail(null)} title={detail?.patientName ?? ''}>
        {detail ? (
          <View style={styles.root}>
            {detail.lines.map((line) => (
              <View key={line.id} style={[styles.line, { borderColor: theme.border }]} testID={`dispense-line-${line.id}`}>
                <Text style={[styles.lineName, { color: theme.foreground }]}>{[line.medication, line.dose, line.frequency].filter(Boolean).join(' • ')}</Text>
                <View style={styles.chips}>
                  {data.products.map((product) => {
                    const active = productByLine[line.id] === product.id
                    return (
                      <Pressable
                        key={product.id}
                        testID={`dispense-product-${line.id}-${product.id}`}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active }}
                        onPress={() => setProductByLine({ ...productByLine, [line.id]: product.id })}
                        style={[styles.chip, { borderColor: active ? theme.primary : theme.border }]}
                      >
                        <Text style={[styles.chipLabel, { color: active ? theme.primary : theme.foreground }]}>
                          {`${product.name} (${productAvailable(data, product.id, today)} ${product.unit})`}
                        </Text>
                      </Pressable>
                    )
                  })}
                </View>
                <Field label={translate('Quantity')} value={quantityByLine[line.id] ?? ''} onChangeText={(quantity) => setQuantityByLine({ ...quantityByLine, [line.id]: quantity })} keyboardType="numeric" testID={`dispense-quantity-${line.id}`} />
              </View>
            ))}
            <Pressable
              testID="dispense-bill-toggle"
              accessibilityRole="button"
              accessibilityState={{ selected: billAfter }}
              onPress={() => setBillAfter(!billAfter)}
              style={[styles.chip, { alignSelf: 'flex-start', borderColor: billAfter ? theme.primary : theme.border }]}
            >
              <Text style={[styles.chipLabel, { color: billAfter ? theme.primary : theme.foreground }]}>{translate('Bill after dispensing')}</Text>
            </Pressable>
            <Pressable testID="dispense-submit" accessibilityRole="button" onPress={dispense} style={[styles.submit, { backgroundColor: theme.primary }]}>
              <Text style={[styles.submitLabel, { color: theme.primaryForeground }]}>{translate('Dispense')}</Text>
            </Pressable>

            {unbilled(data, detail.id).map((dispensing) => (
              <View key={dispensing.id} style={styles.billRow}>
                <Text style={[styles.body, { color: theme.foreground }]}>
                  {`${translate('Dispensed')} ${formatDate(dispensing.dispensedAt)} • ${formatMoney(dispensing.lines.reduce((sum, line) => sum + line.quantity * line.unitPriceMinor, 0), data.pharmacy.currency)}`}
                </Text>
                <Pressable testID={`dispensing-bill-${dispensing.id}`} accessibilityRole="button" onPress={() => onDispatch({ type: 'dispensingBill', dispensingId: dispensing.id })} style={[styles.chip, { borderColor: theme.border }]}>
                  <Text style={[styles.chipLabel, { color: theme.primary }]}>{translate('Bill')}</Text>
                </Pressable>
              </View>
            ))}
          </View>
        ) : null}
      </Sheet>
    </View>
  )
}

const styles = StyleSheet.create({
  root: { gap: 10 },
  body: { fontSize: 14 },
  rejection: { fontSize: 14, fontWeight: '600' },
  line: { borderWidth: 1, borderRadius: 12, padding: 10, gap: 8 },
  lineName: { fontSize: 15, fontWeight: '600' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, minHeight: 44, justifyContent: 'center' },
  chipLabel: { fontSize: 14, fontWeight: '600' },
  submit: { minHeight: 52, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  submitLabel: { fontSize: 16, fontWeight: '700' },
  billRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
})
