import { useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import type { PharmacyAction, Supplier } from '@groundwork/clinic-core'
import { Field } from '../../components/field'
import { ListRow } from '../../components/list-row'
import { Sheet } from '../../components/sheet'
import { useTheme } from '../../components/theme'
import { translate } from '../../lib/i18n'

export interface SupplierListProps {
  suppliers: Supplier[]
  onDispatch: (action: PharmacyAction) => void
}

interface Draft {
  name: string
  phone: string
  email: string
  address: string
}

const emptyDraft = (): Draft => ({ name: '', phone: '', email: '', address: '' })
const draftOf = (supplier: Supplier): Draft => ({ name: supplier.name, phone: supplier.phone ?? '', email: supplier.email ?? '', address: supplier.address ?? '' })
const optional = (value: string): string | undefined => value.trim() || undefined

/** Supplier list with add/edit in one sheet (desktop supplier-dialog parity). */
export const SupplierList = ({ suppliers, onDispatch }: SupplierListProps) => {
  const theme = useTheme()
  const [editing, setEditing] = useState<Supplier | 'new' | null>(null)
  const [draft, setDraft] = useState<Draft>(emptyDraft)
  const [error, setError] = useState<string | null>(null)

  const open = (target: Supplier | 'new'): void => {
    setEditing(target)
    setDraft(target === 'new' ? emptyDraft() : draftOf(target))
    setError(null)
  }

  const submit = (): void => {
    if (!draft.name.trim()) return setError(translate('Give the supplier a name.'))
    const name = draft.name.trim()
    if (suppliers.some((row) => row.id !== (editing === 'new' ? undefined : editing?.id) && row.name.toLowerCase() === name.toLowerCase())) {
      return setError(`${name} is already in the supplier list.`)
    }
    const payload = { name, phone: optional(draft.phone), email: optional(draft.email), address: optional(draft.address) }
    if (editing !== 'new' && editing) onDispatch({ type: 'supplierUpdate', id: editing.id, patch: payload })
    else onDispatch({ type: 'supplierCreate', supplier: payload })
    setEditing(null)
  }

  return (
    <View style={styles.root}>
      <Pressable testID="supplier-add" accessibilityRole="button" onPress={() => open('new')} style={[styles.addButton, { borderColor: theme.border }]}>
        <Text style={[styles.addLabel, { color: theme.primary }]}>{translate('Add supplier')}</Text>
      </Pressable>
      {suppliers.length === 0 ? (
        <Text style={[styles.empty, { color: theme.mutedForeground }]}>{translate('No suppliers yet.')}</Text>
      ) : (
        suppliers.map((supplier) => (
          <ListRow
            key={supplier.id}
            testID={`supplier-row-${supplier.id}`}
            title={supplier.name}
            subtitle={[supplier.phone, supplier.email, supplier.address].filter(Boolean).join(' • ')}
            onPress={() => open(supplier)}
          />
        ))
      )}

      <Sheet visible={editing !== null} onClose={() => setEditing(null)} title={editing === 'new' || editing === null ? translate('Add supplier') : translate('Edit supplier')}>
        <Field label={translate('Supplier name')} value={draft.name} onChangeText={(name) => setDraft({ ...draft, name })} accessibilityLabel={translate('Supplier name')} testID="supplier-name" />
        <Field label={translate('Phone')} value={draft.phone} onChangeText={(phone) => setDraft({ ...draft, phone })} keyboardType="phone-pad" accessibilityLabel={translate('Phone')} testID="supplier-phone" />
        <Field label={translate('Email')} value={draft.email} onChangeText={(email) => setDraft({ ...draft, email })} keyboardType="email-address" accessibilityLabel={translate('Email')} testID="supplier-email" />
        <Field label={translate('Address')} value={draft.address} onChangeText={(address) => setDraft({ ...draft, address })} accessibilityLabel={translate('Address')} testID="supplier-address" />
        {error ? (
          <Text style={[styles.error, { color: theme.destructive }]} accessibilityRole="alert" testID="supplier-form-error">
            {error}
          </Text>
        ) : null}
        <Pressable testID="supplier-submit" accessibilityRole="button" onPress={submit} style={[styles.submit, { backgroundColor: theme.primary }]}>
          <Text style={[styles.submitLabel, { color: theme.primaryForeground }]}>{editing === 'new' ? translate('Add supplier') : translate('Save changes')}</Text>
        </Pressable>
      </Sheet>
    </View>
  )
}

const styles = StyleSheet.create({
  root: { gap: 8 },
  addButton: { minHeight: 44, borderWidth: 1, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  addLabel: { fontSize: 15, fontWeight: '600' },
  empty: { fontSize: 14 },
  error: { fontSize: 14, fontWeight: '600' },
  submit: { minHeight: 52, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  submitLabel: { fontSize: 16, fontWeight: '700' },
})
