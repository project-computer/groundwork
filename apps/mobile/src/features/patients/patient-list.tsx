import { useMemo, useState } from 'react'
import { FlatList, StyleSheet, View } from 'react-native'
import type { ClinicState } from '@groundwork/clinic-core'
import { formatAge } from '@groundwork/clinic-core/lib/format'
import { EmptyState } from '../../components/empty-state'
import { Field } from '../../components/field'
import { ListRow } from '../../components/list-row'
import { translate } from '../../lib/i18n'
import { searchPatients } from './search'

export interface PatientListProps {
  data: ClinicState
  onOpenPatient: (id: string) => void
}

/** Read-only patient browser (Phase 2): search incl. full-chip quick-open,
 * rows open the read-only profile. No write actions in this phase. */
export const PatientList = ({ data, onOpenPatient }: PatientListProps) => {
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

  return (
    <View style={styles.root}>
      <Field
        testID="patient-search"
        value={query}
        onChangeText={onQuery}
        placeholder={translate('Search by patient, MRN, owner, phone or microchip')}
      />
      {data.patients.length === 0 ? (
        <EmptyState
          icon="people-outline"
          title={translate('No patients yet')}
          message={translate('Patients synced to this device will appear here.')}
        />
      ) : results.length === 0 ? (
        <EmptyState
          icon="search-outline"
          title={translate('No matches')}
          message={translate('Try a different name, MRN, owner, phone or microchip.')}
        />
      ) : (
        <FlatList
          data={results}
          keyExtractor={(patient) => patient.id}
          contentContainerStyle={styles.list}
          initialNumToRender={12}
          maxToRenderPerBatch={12}
          windowSize={5}
          renderItem={({ item }) => {
            const owner = ownerById.get(item.ownerId)
            const demographics = [translate(item.species), translate(item.sex), formatAge(item.birthDate)].filter(Boolean).join(' • ')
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
})
