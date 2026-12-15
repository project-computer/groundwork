import { useMemo, useState } from 'react'
import { FlatList, Pressable, Text, TextInput, View } from 'react-native'
import { useRouter } from 'expo-router'
import { Trans, useLingui } from '@lingui/react/macro'
import { useMobileStore } from '../../src/store/mobile-store'
import { filterPatients, patientByMicrochip } from '../../src/features/patients/filter'
import { PatientRow } from '../../src/features/patients/PatientRow'
import { Screen, SectionTitle, themeStyles } from '../../src/components/ui'
import { useTheme } from '../../src/theme'

export default function PatientsScreen() {
  const { t } = useLingui()
  const theme = useTheme()
  const styles = themeStyles(theme)
  const router = useRouter()
  const { data } = useMobileStore()
  const [query, setQuery] = useState('')
  const ownerById = useMemo(() => new Map(data.owners.map((o) => [o.id, o])), [data.owners])
  const results = useMemo(() => filterPatients(data.patients, data.owners, query), [data.patients, data.owners, query])

  const onQuery = (value: string) => {
    setQuery(value)
    // Full-chip scan: open the patient immediately, like desktop search.
    const match = patientByMicrochip(data.patients, value)
    if (match) {
      setQuery('')
      router.push(`/patients/${match.id}`)
    }
  }

  return (
    <Screen>
      <SectionTitle>
        <Trans>Patients</Trans>
      </SectionTitle>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Pressable accessibilityRole="button" onPress={() => router.push('/patients/new')} style={[styles.primaryButton, { flex: 1 }]}>
          <Text style={styles.primaryButtonText}>
            <Trans>Register patient</Trans>
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push('/scan-patient')}
          style={[{ borderWidth: 1, borderColor: theme.border, borderRadius: 12, paddingVertical: 12, paddingHorizontal: 16, alignItems: 'center' as const, backgroundColor: theme.card }]}
        >
          <Text style={{ color: theme.text, fontWeight: '600' }}>
            <Trans>Scan</Trans>
          </Text>
        </Pressable>
      </View>
      <TextInput
        autoCapitalize="none"
        autoCorrect={false}
        onChangeText={onQuery}
        placeholder={t`Search by patient, MRN, owner, phone or microchip`}
        placeholderTextColor={theme.muted}
        style={styles.input}
        value={query}
      />
      {results.length === 0 ? (
        <Text style={{ color: theme.muted }}>
          <Trans>No patients found.</Trans>
        </Text>
      ) : (
        <FlatList
          contentContainerStyle={{ gap: 10 }}
          data={results}
          keyExtractor={(p) => p.id}
          renderItem={({ item }) => (
            <PatientRow patient={item} owner={ownerById.get(item.ownerId)} onPress={() => router.push(`/patients/${item.id}`)} />
          )}
        />
      )}
      <View style={{ height: 8 }} />
    </Screen>
  )
}
