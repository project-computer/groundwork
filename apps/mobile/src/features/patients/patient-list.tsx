import { useMemo, useState, type ReactNode } from 'react'
import { FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native'
import type { ClinicState, Sex, Species } from '@groundwork/clinic-core'
import { formatAge } from '@groundwork/clinic-core/lib/format'
import { EmptyState } from '../../components/empty-state'
import { Field } from '../../components/field'
import { ListRow } from '../../components/list-row'
import { useTheme } from '../../components/theme'
import { translate } from '../../lib/i18n'
import { searchPatients } from './search'

export interface PatientListProps {
  data: ClinicState
  onOpenPatient: (id: string) => void
  /** Opens the register-an-Owner + Patient modal; absent hides the entry. */
  onRegisterPatient?: () => void
  /** Pull-to-refresh (sync cycle): wired to the store's syncNow by the screen. */
  refreshing?: boolean
  onRefresh?: () => void
}

const SPECIES_LABEL: Record<Species, () => string> = {
  Bird: () => translate('Bird'),
  Cat: () => translate('Cat'),
  Dog: () => translate('Dog'),
  Other: () => translate('Other'),
  Rabbit: () => translate('Rabbit'),
}

const SEX_LABEL: Record<Sex, () => string> = {
  Female: () => translate('Female'),
  'Female (spayed)': () => translate('Female (spayed)'),
  Male: () => translate('Male'),
  'Male (neutered)': () => translate('Male (neutered)'),
  Unknown: () => translate('Unknown'),
}

/** Patient browser: search incl. full-chip quick-open, rows open the
 * read-only profile, the register entry opens the W2 modal, and
 * pull-to-refresh runs on the list and empty states alike. */
export const PatientList = ({ data, onOpenPatient, onRegisterPatient, refreshing = false, onRefresh }: PatientListProps) => {
  const theme = useTheme()
  const [query, setQuery] = useState('')
  const ownerById = useMemo(() => new Map(data.owners.map((owner) => [owner.id, owner])), [data.owners])
  const { results } = useMemo(() => searchPatients(data, query), [data, query])

  const onQuery = (value: string): void => {
    setQuery(value)
    const { quickOpenId } = searchPatients(data, value)
    if (quickOpenId) {
      setQuery('')
      onOpenPatient(quickOpenId)
    }
  }

  const refreshControl = onRefresh ? (
    <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={theme.primary} colors={[theme.primary]} />
  ) : undefined
  const withRefresh = (emptyState: ReactNode): ReactNode => (
    <ScrollView refreshControl={refreshControl} contentContainerStyle={styles.list}>
      {emptyState}
    </ScrollView>
  )

  return (
    <View style={styles.root}>
      <Field
        testID="patient-search"
        value={query}
        onChangeText={onQuery}
        placeholder={translate('Search by patient, MRN, owner, phone or microchip')}
      />
      {onRegisterPatient ? (
        <Pressable
          testID="register-patient-open"
          accessibilityRole="button"
          onPress={onRegisterPatient}
          style={[styles.registerButton, { backgroundColor: theme.primary }]}
        >
          <Text style={[styles.registerLabel, { color: theme.primaryForeground }]}>{translate('Register patient')}</Text>
        </Pressable>
      ) : null}
      {data.patients.length === 0 ? (
        withRefresh(
          <EmptyState
            icon="people-outline"
            title={translate('No patients yet')}
            message={translate('Patients synced to this device will appear here.')}
          />,
        )
      ) : results.length === 0 ? (
        withRefresh(
          <EmptyState
            icon="search-outline"
            title={translate('No matches')}
            message={translate('Try a different name, MRN, owner, phone or microchip.')}
          />,
        )
      ) : (
        <FlatList
          testID="patient-list"
          data={results}
          keyExtractor={(patient) => patient.id}
          contentContainerStyle={styles.list}
          initialNumToRender={12}
          maxToRenderPerBatch={12}
          windowSize={5}
          refreshControl={refreshControl}
          renderItem={({ item }) => {
            const owner = ownerById.get(item.ownerId)
            const demographics = [SPECIES_LABEL[item.species](), SEX_LABEL[item.sex](), formatAge(item.birthDate)].filter(Boolean).join(' • ')
            return (
              <ListRow
                testID={`patient-row-${item.id}`}
                title={item.name}
                subtitle={[item.mrn, demographics, owner?.name].filter(Boolean).join(' • ')}
                onPress={() => onOpenPatient(item.id)}
              />
            )
          }}
        />
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, gap: 12, paddingHorizontal: 16 },
  list: { gap: 8, paddingBottom: 16 },
  registerButton: { minHeight: 52, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  registerLabel: { fontSize: 16, fontWeight: '600' },
})
