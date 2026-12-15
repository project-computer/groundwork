import { useState } from 'react'
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { Trans, useLingui } from '@lingui/react/macro'
import * as Crypto from 'expo-crypto'
import type { Visit } from '@clinic-core/domain/types'
import { formatDate } from '@clinic-core/lib/format'
import { useMobileStore } from '../../src/store/mobile-store'
import { Card, Screen, SectionTitle, themeStyles } from '../../src/components/ui'
import { useTheme } from '../../src/theme'

const Section = ({ title, children }: { title: string; children: React.ReactNode }) => {
  const theme = useTheme()
  return (
    <Card>
      <Text style={{ color: theme.text, fontWeight: '700', fontSize: 15 }}>{title}</Text>
      {children}
    </Card>
  )
}

export default function EncounterScreen() {
  const { t } = useLingui()
  const theme = useTheme()
  const styles = themeStyles(theme)
  const router = useRouter()
  const { id } = useLocalSearchParams<{ id: string }>()
  const { data, dispatch, session } = useMobileStore()
  const visit = data.visits.find((v) => v.id === id)
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  if (!visit) {
    return (
      <Screen>
        <Text style={{ color: theme.muted }}>
          <Trans>Visit not found.</Trans>
        </Text>
      </Screen>
    )
  }
  const patient = data.patients.find((p) => p.id === visit.patientId)
  const patchVisit = (partial: Partial<Visit>) => dispatch({ type: 'visitPatch', visitId: visit.id, patch: partial })

  const txText = visit.tx.items.map((item) => item.description).join('\n')
  const rxText = visit.rx.items
    .map((item) => [item.medication, item.dose, item.route, item.frequency, item.duration, item.instructions].filter(Boolean).join(' '))
    .join('\n')

  return (
    <ScrollView style={{ backgroundColor: theme.background }}>
      <Screen>
        <SectionTitle>{patient?.name ?? ''}</SectionTitle>
        <Text style={{ color: theme.muted }}>{formatDate(visit.openedAt)}</Text>
        {session.lastRejection ? <Text style={styles.errorText}>{session.lastRejection.message}</Text> : null}

        <Section title={t`CC`}>
          <TextInput multiline onChangeText={(v) => patchVisit({ cc: v })} style={styles.input} value={visit.cc} />
        </Section>
        <Section title={t`Hx`}>
          <TextInput multiline onChangeText={(v) => patchVisit({ hx: v })} style={styles.input} value={visit.hx} />
        </Section>
        <Section title={t`PE`}>
          <View style={{ gap: 8 }}>
            {(
              [
                ['weightKg', 'Weight (kg)'],
                ['tempC', 'Temp (°C)'],
                ['heartRate', 'Heart rate'],
                ['respRate', 'Resp rate'],
              ] as const
            ).map(([key, label]) => (
              <View key={key}>
                <Text style={{ color: theme.muted, marginBottom: 4 }}>{label}</Text>
                <TextInput
                  keyboardType="decimal-pad"
                  onChangeText={(v) => patchVisit({ pe: { ...visit.pe, [key]: v } })}
                  style={styles.input}
                  value={visit.pe[key]}
                />
              </View>
            ))}
            <TextInput
              multiline
              onChangeText={(v) => patchVisit({ pe: { ...visit.pe, notes: v } })}
              placeholder={t`PE notes`}
              placeholderTextColor={theme.muted}
              style={styles.input}
              value={visit.pe.notes}
            />
          </View>
        </Section>
        <Section title={t`Assessment`}>
          <TextInput
            multiline
            onChangeText={(v) => patchVisit({ assessment: { ...visit.assessment, notes: v } })}
            style={styles.input}
            value={visit.assessment.notes}
          />
          {visit.assessment.diagnoses.map((d) => (
            <Text key={d.id} style={{ color: theme.text }}>
              • {d.description} ({d.status})
            </Text>
          ))}
        </Section>
        <Section title={t`TX`}>
          <TextInput
            multiline
            onChangeText={(v) =>
              patchVisit({
                tx: {
                  items: v
                    .split('\n')
                    .filter((line) => line.trim())
                    .map((description, i): Visit['tx']['items'][number] => ({ id: visit.tx.items[i]?.id ?? Crypto.randomUUID(), description })),
                },
              })
            }
            placeholder={t`One treatment per line`}
            placeholderTextColor={theme.muted}
            style={styles.input}
            value={txText}
          />
        </Section>
        <Section title={t`RX`}>
          <TextInput
            multiline
            onChangeText={(v) =>
              patchVisit({
                rx: {
                  items: v
                    .split('\n')
                    .filter((line) => line.trim())
                    .map((line, i): Visit['rx']['items'][number] => {
                      const prev = visit.rx.items[i]
                      return prev
                        ? { ...prev, medication: line }
                        : { id: Crypto.randomUUID(), medication: line, dose: '', route: '', frequency: '', duration: '' }
                    }),
                },
              })
            }
            placeholder={t`One medication per line`}
            placeholderTextColor={theme.muted}
            style={styles.input}
            value={rxText}
          />
        </Section>
        <Section title={t`Plan`}>
          <TextInput multiline onChangeText={(v) => patchVisit({ plan: { ...visit.plan, text: v } })} style={styles.input} value={visit.plan.text} />
          <TextInput
            onChangeText={(v) => patchVisit({ plan: { ...visit.plan, followUpDate: v || undefined } })}
            placeholder={t`Follow-up date (YYYY-MM-DD)`}
            placeholderTextColor={theme.muted}
            style={styles.input}
            value={visit.plan.followUpDate ?? ''}
          />
        </Section>

        {confirmDiscard ? (
          <Card>
            <Text style={{ color: theme.text }}>
              <Trans>Discard this visit? The record is removed and its appointment returns to the waiting queue.</Trans>
            </Text>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  dispatch({ type: 'visitDiscard', visitId: visit.id })
                  router.back()
                }}
                style={[styles.primaryButton, { backgroundColor: '#b3261e', flex: 1 }]}
              >
                <Text style={styles.primaryButtonText}>
                  <Trans>Discard visit</Trans>
                </Text>
              </Pressable>
              <Pressable accessibilityRole="button" onPress={() => setConfirmDiscard(false)} style={[styles.primaryButton, { backgroundColor: theme.card, borderWidth: 1, borderColor: theme.border, flex: 1 }]}>
                <Text style={{ color: theme.text, fontWeight: '600' }}>
                  <Trans>Keep visit</Trans>
                </Text>
              </Pressable>
            </View>
          </Card>
        ) : (
          <Pressable accessibilityRole="button" onPress={() => setConfirmDiscard(true)} style={[styles.primaryButton, { backgroundColor: '#b3261e' }]}>
            <Text style={styles.primaryButtonText}>
              <Trans>Discard visit</Trans>
            </Text>
          </Pressable>
        )}
        <View style={{ height: 24 }} />
      </Screen>
    </ScrollView>
  )
}
