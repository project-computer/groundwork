import { useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { formatMoney, PAYMENT_METHODS, type PaymentMethod } from '@groundwork/clinic-core'
import { Field } from '../../components/field'
import { Sheet } from '../../components/sheet'
import { useTheme } from '../../components/theme'
import { translate } from '../../lib/i18n'

const METHOD_LABEL: Record<PaymentMethod, () => string> = {
  cash: () => translate('Cash'),
  bank_transfer: () => translate('Bank transfer'),
  qr: () => translate('QR payment'),
  card: () => translate('Card'),
  other: () => translate('Other'),
}

export const paymentMethodLabel = (method: PaymentMethod): string => METHOD_LABEL[method]()

export interface PaymentInputDraft {
  method: PaymentMethod
  reference?: string
}

export interface PaymentSheetProps {
  visible: boolean
  totalMinor: number
  currency: string
  /** Methods enabled in Settings; defaults to every method. */
  methods?: readonly PaymentMethod[]
  onClose: () => void
  onPay: (payment: PaymentInputDraft) => void
}

const toMinor = (value: string): number => Math.round(Number(value || '0') * 100)

/** Take payment for a bill (desktop sale-dialogs parity): the amount is the
 * bill total; cash shows the change due from the amount received. */
export const PaymentSheet = ({ visible, totalMinor, currency, methods = PAYMENT_METHODS, onClose, onPay }: PaymentSheetProps) => {
  const theme = useTheme()
  const [method, setMethod] = useState<PaymentMethod>('cash')
  const [received, setReceived] = useState('')
  const [reference, setReference] = useState('')
  const [error, setError] = useState<string | null>(null)

  const receivedMinor = toMinor(received)
  const changeMinor = receivedMinor - totalMinor

  const close = (): void => {
    setReceived('')
    setReference('')
    setError(null)
    onClose()
  }

  const pay = (): void => {
    if (method === 'cash' && received.trim() !== '' && receivedMinor < totalMinor) {
      return setError(translate('The amount received is less than the total.'))
    }
    onPay({ method, reference: reference.trim() || undefined })
    setReceived('')
    setReference('')
    setError(null)
  }

  return (
    <Sheet visible={visible} onClose={close} title={translate('Take payment')}>
      <Text style={[styles.total, { color: theme.foreground }]} testID="payment-total">{`${translate('Total')}: ${formatMoney(totalMinor, currency)}`}</Text>
      <View style={styles.chips}>
        {methods.map((value) => {
          const active = value === method
          return (
            <Pressable
              key={value}
              testID={`payment-method-${value}`}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              onPress={() => {
                setMethod(value)
                setError(null)
              }}
              style={[styles.chip, { borderColor: active ? theme.primary : theme.border }]}
            >
              <Text style={[styles.chipLabel, { color: active ? theme.primary : theme.foreground }]}>{METHOD_LABEL[value]()}</Text>
            </Pressable>
          )
        })}
      </View>
      {method === 'cash' ? (
        <>
          <Field label={translate('Amount received')} value={received} onChangeText={setReceived} keyboardType="decimal-pad" accessibilityLabel={translate('Amount received')} testID="payment-received" />
          <Text style={[styles.change, { color: changeMinor < 0 ? theme.destructive : theme.foreground }]} testID="payment-change">{`${translate('Change')}: ${formatMoney(Math.max(changeMinor, 0), currency)}`}</Text>
        </>
      ) : (
        <Field label={translate('Reference (optional)')} value={reference} onChangeText={setReference} accessibilityLabel={translate('Reference (optional)')} testID="payment-reference" />
      )}
      {error ? (
        <Text style={[styles.error, { color: theme.destructive }]} accessibilityRole="alert" testID="payment-error">
          {error}
        </Text>
      ) : null}
      <Pressable testID="payment-pay" accessibilityRole="button" onPress={pay} style={[styles.pay, { backgroundColor: theme.primary }]}>
        <Text style={[styles.payLabel, { color: theme.primaryForeground }]}>{translate('Pay')}</Text>
      </Pressable>
    </Sheet>
  )
}

const styles = StyleSheet.create({
  total: { fontSize: 20, fontWeight: '700' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, minHeight: 44, justifyContent: 'center' },
  chipLabel: { fontSize: 14, fontWeight: '600' },
  change: { fontSize: 16, fontWeight: '600' },
  error: { fontSize: 14, fontWeight: '600' },
  pay: { minHeight: 52, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  payLabel: { fontSize: 16, fontWeight: '700' },
})
