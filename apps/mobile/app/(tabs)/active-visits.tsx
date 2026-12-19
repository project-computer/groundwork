import type { Visit } from '@vetcare/api-client'
import { useFocusEffect, useRouter } from 'expo-router'
import { useCallback, useState } from 'react'
import {
  FlatList,
  Pressable,
  RefreshControl,
  Text,
  View,
} from 'react-native'
import { api } from '../../src/api'
import { useTheme } from '../../src/theme'

const ActiveVisits = () => {
  const theme = useTheme()
  const router = useRouter()
  const [visits, setVisits] = useState<Visit[]>([])
  const [error, setError] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)

  const load = useCallback(async () => {
    setRefreshing(true)
    try {
      setVisits(await api.listVisits('draft'))
      setError(null)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setRefreshing(false)
    }
  }, [])

  useFocusEffect(
    useCallback(() => {
      void load()
    }, [load]),
  )

  return (
    <View
      style={{
        flex: 1,
        backgroundColor: theme.colors.background,
        padding: theme.spacing.lg,
      }}
    >
      <Pressable
        onPress={() => router.push('/scan')}
        style={{
          backgroundColor: theme.colors.primary,
          borderRadius: 12,
          padding: theme.spacing.md,
          alignItems: 'center',
          marginBottom: theme.spacing.lg,
        }}
      >
        <Text style={{ color: '#ffffff', fontWeight: '600' }}>
          Scan desktop QR
        </Text>
      </Pressable>

      {error === null ? null : (
        <Text style={{ color: theme.colors.danger, marginBottom: 12 }}>
          {error}
        </Text>
      )}

      <FlatList
        data={visits}
        keyExtractor={(visit) => visit.id}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void load()}
          />
        }
        ListEmptyComponent={
          <Text style={{ color: theme.colors.muted }}>
            No active visits on the floor.
          </Text>
        }
        renderItem={({ item }) => (
          <Pressable
            onPress={() =>
              router.push({
                pathname: '/capture/photo',
                params: { visitId: item.id, patientId: item.patient_id },
              })
            }
            style={{
              backgroundColor: theme.colors.card,
              borderColor: theme.colors.border,
              borderWidth: 1,
              borderRadius: 12,
              padding: theme.spacing.md,
              marginBottom: theme.spacing.sm,
            }}
          >
            <Text style={{ color: theme.colors.text, fontWeight: '600' }}>
              {item.cc === '' ? 'Visit' : item.cc} · {item.id.slice(0, 8)}
            </Text>
            <Text style={{ color: theme.colors.muted, marginTop: 4 }}>
              updated {new Date(item.updated_at).toLocaleString()}
            </Text>
          </Pressable>
        )}
      />
    </View>
  )
}

export default ActiveVisits
