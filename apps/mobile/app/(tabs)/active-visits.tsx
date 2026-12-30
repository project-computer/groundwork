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
import {
  clearSession,
  createSessionApi,
  isAuthError,
  loadSession,
} from '../../src/auth'
import { useTheme } from '../../src/theme'

const ActiveVisits = () => {
  const theme = useTheme()
  const router = useRouter()
  const [visits, setVisits] = useState<Visit[]>([])
  const [connected, setConnected] = useState<boolean | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)

  const load = useCallback(async () => {
    setRefreshing(true)
    try {
      const session = await loadSession()
      if (session === null) {
        setConnected(false)
        setVisits([])
        return
      }
      setConnected(true)
      setVisits(await createSessionApi(session).listVisits('draft'))
      setError(null)
    } catch (caught) {
      if (isAuthError(caught)) {
        await clearSession()
        setConnected(false)
        setError(
          'This device was disconnected. Connect it again with the clinic enrolment token.',
        )
        return
      }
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

  if (connected === false) {
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: theme.colors.background,
          padding: theme.spacing.lg,
          gap: theme.spacing.md,
        }}
      >
        <Text style={{ color: theme.colors.text, fontWeight: '600' }}>
          Connect this device
        </Text>
        <Text style={{ color: theme.colors.muted }}>
          This tablet is not enrolled with a clinic yet. Enter the clinic server
          address and enrolment token to see active visits.
        </Text>
        {error === null ? null : (
          <Text style={{ color: theme.colors.danger }}>{error}</Text>
        )}
        <Pressable
          onPress={() => router.push('/enrol')}
          style={{
            backgroundColor: theme.colors.primary,
            borderRadius: 12,
            padding: theme.spacing.md,
            alignItems: 'center',
          }}
        >
          <Text style={{ color: '#ffffff', fontWeight: '600' }}>
            Connect this device
          </Text>
        </Pressable>
      </View>
    )
  }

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
            {connected === null
              ? 'Loading active visits…'
              : 'No active visits on the floor.'}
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
