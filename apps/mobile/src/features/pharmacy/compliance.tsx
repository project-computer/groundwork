import { useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { attentionBatches, isExpired, productAvailable, type PharmacyAction, type PharmacyState } from '@groundwork/clinic-core'
import { formatDate, formatExpiry, formatQuantity, todayKey } from '@groundwork/clinic-core/lib/format'
import { Field } from '../../components/field'
import { useTheme } from '../../components/theme'
import { translate } from '../../lib/i18n'

export interface ComplianceProps {
  data: PharmacyState
  onDispatch: (action: PharmacyAction) => void
  /** Writes the export file and opens the share sheet. */
  onExport: (fileName: string, content: string) => void
}

/** What the app knows and what is missing: expired/expiring stock, low stock,
 * the license profile. Recording the license does not make the pharmacy
 * compliant, and the copy keeps saying so. */
export const Compliance = ({ data, onDispatch, onExport }: ComplianceProps) => {
  const theme = useTheme()
  const today = todayKey()
  const license = data.pharmacy.license
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(() => ({
    licenseNumber: license?.licenseNumber ?? '',
    licenseType: license?.licenseType ?? '',
    responsiblePractitioner: license?.responsiblePractitioner ?? '',
    premisesAddress: license?.premisesAddress ?? '',
    validFrom: license?.validFrom ?? '',
    validUntil: license?.validUntil ?? '',
  }))

  const expired = attentionBatches(data, today).filter((row) => row.expired)
  const expiring = attentionBatches(data, today, 3).filter((row) => !row.expired)
  const lowStock = data.products
    .map((product) => ({ product, available: productAvailable(data, product.id, today) }))
    .filter(({ product, available }) => available <= product.minimumStock)
  const unclassified = data.products.filter((product) => product.regulatory === 'unclassified')
  const productName = (productId: string): string => data.products.find((product) => product.id === productId)?.name ?? productId

  const attention = [
    !license?.licenseNumber || !license?.responsiblePractitioner ? translate('The license number or the responsible practitioner is missing.') : null,
    license?.validUntil && isExpired(license.validUntil, today) ? `${translate('The recorded license expired on')} ${formatDate(license.validUntil)}.` : null,
    unclassified.length > 0 ? `${unclassified.length} ${translate('products have no regulatory classification.')}` : null,
    expired.length > 0 ? `${expired.length} ${translate('expired batches still hold stock.')}` : null,
  ].filter((row): row is string => row !== null)

  const exportRecords = (): void => {
    const lines = [
      'VetCare compliance export',
      `Pharmacy: ${data.pharmacy.name}`,
      `Generated: ${new Date().toISOString()}`,
      `License: ${license?.licenseNumber ?? '-'} (${license?.licenseType ?? '-'})`,
      `Responsible practitioner: ${license?.responsiblePractitioner ?? '-'}`,
      `License valid until: ${license?.validUntil ?? '-'}`,
      '',
      'Expired batches:',
      ...expired.map(({ batch, remaining }) => `- ${productName(batch.productId)} | lot ${batch.batchNumber} | expiry ${batch.expiryDate ?? '-'} | ${formatQuantity(remaining)}`),
      '',
      'Expiring within 90 days:',
      ...expiring.map(({ batch, remaining }) => `- ${productName(batch.productId)} | lot ${batch.batchNumber} | expiry ${batch.expiryDate ?? '-'} | ${formatQuantity(remaining)}`),
      '',
      'Low stock:',
      ...lowStock.map(({ product, available }) => `- ${product.name} | available ${formatQuantity(available)} / minimum ${formatQuantity(product.minimumStock)} ${product.unit}`),
      '',
      `Products without a regulatory classification: ${unclassified.length}`,
      'This export records what the app knows; it is not proof of pharmacy compliance.',
    ]
    onExport(`vetcare-compliance-${today}.txt`, lines.join('\n'))
  }

  const saveLicense = (): void => {
    onDispatch({
      type: 'pharmacyUpdate',
      patch: {
        license: {
          ...draft,
          updatedAt: new Date().toISOString(),
        },
      },
    })
    setEditing(false)
  }

  const section = (title: string, testID?: string): React.ReactNode => (
    <Text style={[styles.section, { color: theme.foreground }]} accessibilityRole="header" testID={testID}>
      {title}
    </Text>
  )

  return (
    <View style={styles.root}>
      {section(translate('License profile'), 'license-section')}
      {editing ? (
        <View style={styles.root}>
          <Field label={translate('License number')} value={draft.licenseNumber} onChangeText={(licenseNumber) => setDraft({ ...draft, licenseNumber })} testID="license-number" />
          <Field label={translate('License type')} value={draft.licenseType} onChangeText={(licenseType) => setDraft({ ...draft, licenseType })} testID="license-type" />
          <Field label={translate('Responsible practitioner')} value={draft.responsiblePractitioner} onChangeText={(responsiblePractitioner) => setDraft({ ...draft, responsiblePractitioner })} testID="license-practitioner" />
          <Field label={translate('Premises address')} value={draft.premisesAddress} onChangeText={(premisesAddress) => setDraft({ ...draft, premisesAddress })} testID="license-address" />
          <Field label={translate('Valid from (YYYY-MM-DD)')} value={draft.validFrom} onChangeText={(validFrom) => setDraft({ ...draft, validFrom })} testID="license-from" />
          <Field label={translate('Valid until (YYYY-MM-DD)')} value={draft.validUntil} onChangeText={(validUntil) => setDraft({ ...draft, validUntil })} testID="license-until" />
          <Pressable testID="license-save" accessibilityRole="button" onPress={saveLicense} style={[styles.button, { backgroundColor: theme.primary }]}>
            <Text style={[styles.buttonLabel, { color: theme.primaryForeground }]}>{translate('Save changes')}</Text>
          </Pressable>
        </View>
      ) : (
        <View style={styles.root}>
          <Text style={[styles.body, { color: theme.foreground }]} testID="license-summary">
            {`${license?.licenseNumber || translate('No license recorded')} • ${license?.licenseType ?? '—'}`}
          </Text>
          <Text style={[styles.hint, { color: theme.mutedForeground }]}>
            {`${license?.responsiblePractitioner ?? '—'} • ${license?.validUntil ? `${translate('Valid until')} ${formatDate(license.validUntil)}` : '—'}`}
          </Text>
          <Pressable testID="license-edit" accessibilityRole="button" onPress={() => setEditing(true)} style={[styles.button, styles.outline, { borderColor: theme.border }]}>
            <Text style={[styles.buttonLabel, { color: theme.primary }]}>{translate('Edit license')}</Text>
          </Pressable>
        </View>
      )}
      <Text style={[styles.hint, { color: theme.mutedForeground }]}>{translate('Recording the license does not make the pharmacy compliant.')}</Text>

      {section(translate('What needs attention'), 'attention-section')}
      <Text style={[styles.hint, { color: theme.mutedForeground }]}>{translate('Missing information, not a compliance verdict.')}</Text>
      {attention.length === 0 ? (
        <Text style={[styles.body, { color: theme.foreground }]}>{translate('Nothing is missing from the recorded profile.')}</Text>
      ) : (
        attention.map((row) => (
          <Text key={row} style={[styles.body, { color: theme.foreground }]}>
            {`• ${row}`}
          </Text>
        ))
      )}

      {section(translate('Expired stock'), 'expired-section')}
      {expired.length === 0 ? (
        <Text style={[styles.hint, { color: theme.mutedForeground }]}>{translate('No expired batches hold stock.')}</Text>
      ) : (
        expired.map(({ batch, remaining }) => (
          <Text key={batch.id} style={[styles.body, { color: theme.foreground }]} testID={`expired-batch-${batch.id}`}>
            {`${productName(batch.productId)} • ${batch.batchNumber} • ${formatExpiry(batch.expiryDate)} • ${formatQuantity(remaining)}`}
          </Text>
        ))
      )}

      {section(translate('Expiring within 90 days'), 'expiring-section')}
      {expiring.length === 0 ? (
        <Text style={[styles.hint, { color: theme.mutedForeground }]}>{translate('Nothing expires in the next 90 days.')}</Text>
      ) : (
        expiring.map(({ batch, remaining }) => (
          <Text key={batch.id} style={[styles.body, { color: theme.foreground }]} testID={`expiring-batch-${batch.id}`}>
            {`${productName(batch.productId)} • ${batch.batchNumber} • ${formatExpiry(batch.expiryDate)} • ${formatQuantity(remaining)}`}
          </Text>
        ))
      )}

      {section(translate('Low stock'), 'low-stock-section')}
      {lowStock.length === 0 ? (
        <Text style={[styles.hint, { color: theme.mutedForeground }]}>{translate('No product is at or below its minimum.')}</Text>
      ) : (
        lowStock.map(({ product, available }) => (
          <Text key={product.id} style={[styles.body, { color: theme.foreground }]} testID={`low-stock-${product.id}`}>
            {`${product.name} • ${formatQuantity(available)} / ${formatQuantity(product.minimumStock)} ${product.unit}`}
          </Text>
        ))
      )}

      <Pressable testID="compliance-export" accessibilityRole="button" onPress={exportRecords} style={[styles.button, styles.outline, { borderColor: theme.border }]}>
        <Text style={[styles.buttonLabel, { color: theme.primary }]}>{translate('Export compliance records')}</Text>
      </Pressable>
    </View>
  )
}

const styles = StyleSheet.create({
  root: { gap: 8 },
  section: { fontSize: 16, fontWeight: '600', marginTop: 8 },
  body: { fontSize: 14 },
  hint: { fontSize: 13 },
  button: { minHeight: 44, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  outline: { borderWidth: 1 },
  buttonLabel: { fontSize: 15, fontWeight: '600' },
})
