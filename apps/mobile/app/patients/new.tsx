import { useEffect, useRef, useState } from 'react'
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native'
import { useRouter } from 'expo-router'
import { Trans, useLingui } from '@lingui/react/macro'
import * as Crypto from 'expo-crypto'
import { SEXES, SPECIES, type Sex, type Species } from '@clinic-core/domain/types'
import { useMobileStore } from '../../src/store/mobile-store'
import { Screen, SectionTitle, themeStyles } from '../../src/components/ui'
import { useTheme } from '../../src/theme'

const Label = ({ children }: { children: string }) => {
  const theme = useTheme()
  return <Text style={{ color: theme.muted, marginBottom: 6 }}>{children}</Text>
}

const Chips = <T extends string>({ options, value, onChange }: { options: readonly T[]; value: T; onChange: (v: T) => void }) => {
  const theme = useTheme()
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {options.map((option) => (
        <Pressable
          accessibilityRole="button"
          key={option}
          onPress={() => onChange(option)}
          style={{
            borderWidth: 1,
            borderColor: option === value ? theme.primary : theme.border,
            backgroundColor: option === value ? theme.primary : theme.card,
            borderRadius: 999,
            paddingHorizontal: 12,
            paddingVertical: 8,
          }}
        >
          <Text style={{ color: option === value ? '#ffffff' : theme.text, fontWeight: '600' }}>{option}</Text>
        </Pressable>
      ))}
    </View>
  )
}

export default function NewPatientScreen() {
  const { t } = useLingui()
  const theme = useTheme()
  const styles = themeStyles(theme)
  const router = useRouter()
  const { dispatch, session } = useMobileStore()
  const submitted = useRef(false)
  const [ownerName, setOwnerName] = useState('')
  const [ownerPhone, setOwnerPhone] = useState('')
  const [name, setName] = useState('')
  const [species, setSpecies] = useState<Species>('Dog')
  const [sex, setSex] = useState<Sex>('Male')
  const [breed, setBreed] = useState('')
  const [birthDate, setBirthDate] = useState('')
  const [microchip, setMicrochip] = useState('')
  const [weightKg, setWeightKg] = useState('')

  useEffect(() => {
    if (submitted.current && session.lastRejection) submitted.current = false
  }, [session.lastRejection])

  const submit = () => {
    const ownerId = Crypto.randomUUID()
    dispatch({
      type: 'ownerCreate',
      owner: { id: ownerId, name: ownerName.trim(), phone: ownerPhone.trim() },
    })
    dispatch({
      type: 'patientCreate',
      ownerId,
      patient: {
        id: Crypto.randomUUID(),
        name: name.trim(),
        species,
        breed: breed.trim(),
        sex,
        birthDate: birthDate.trim(),
        weightKg: weightKg.trim() || undefined,
        microchip: microchip.trim() || undefined,
        allergies: [],
        medicalAlerts: [],
      },
    })
    submitted.current = true
    router.back()
  }

  const canSubmit = ownerName.trim() && ownerPhone.trim() && name.trim() && birthDate.trim()

  return (
    <ScrollView style={{ backgroundColor: theme.background }}>
      <Screen>
        <SectionTitle>
          <Trans>Register patient</Trans>
        </SectionTitle>
        <View>
          <Label>{t`Owner name`}</Label>
          <TextInput onChangeText={setOwnerName} style={styles.input} value={ownerName} />
        </View>
        <View>
          <Label>{t`Owner phone`}</Label>
          <TextInput keyboardType="phone-pad" onChangeText={setOwnerPhone} style={styles.input} value={ownerPhone} />
        </View>
        <View>
          <Label>{t`Patient name`}</Label>
          <TextInput onChangeText={setName} style={styles.input} value={name} />
        </View>
        <View>
          <Label>{t`Species`}</Label>
          <Chips options={SPECIES} value={species} onChange={setSpecies} />
        </View>
        <View>
          <Label>{t`Sex`}</Label>
          <Chips options={SEXES} value={sex} onChange={setSex} />
        </View>
        <View>
          <Label>{t`Breed`}</Label>
          <TextInput onChangeText={setBreed} style={styles.input} value={breed} />
        </View>
        <View>
          <Label>{t`Birth date (YYYY-MM-DD)`}</Label>
          <TextInput onChangeText={setBirthDate} placeholder="2021-03-12" placeholderTextColor={theme.muted} style={styles.input} value={birthDate} />
        </View>
        <View>
          <Label>{t`Microchip`}</Label>
          <TextInput autoCapitalize="none" autoCorrect={false} onChangeText={setMicrochip} style={styles.input} value={microchip} />
        </View>
        <View>
          <Label>{t`Weight (kg)`}</Label>
          <TextInput keyboardType="decimal-pad" onChangeText={setWeightKg} style={styles.input} value={weightKg} />
        </View>
        {session.lastRejection ? <Text style={styles.errorText}>{session.lastRejection.message}</Text> : null}
        <Pressable accessibilityRole="button" disabled={!canSubmit} onPress={submit} style={[styles.primaryButton, { opacity: canSubmit ? 1 : 0.5 }]}>
          <Text style={styles.primaryButtonText}>
            <Trans>Register</Trans>
          </Text>
        </Pressable>
      </Screen>
    </ScrollView>
  )
}
