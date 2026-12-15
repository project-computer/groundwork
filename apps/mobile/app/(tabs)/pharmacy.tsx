import { useMemo, useState } from 'react'
import { FlatList, Pressable, ScrollView, Text, TextInput, View } from 'react-native'
import { Trans, useLingui } from '@lingui/react/macro'
import { batchRemaining, isExpired } from '@clinic-core/domain/pharmacy'
import { formatMoney, todayKey } from '@clinic-core/lib/format'
import { loadPharmacySyncMeta, savePharmacySyncConfig, savePharmacySyncMeta } from '../../src/platform/secure-store'
import { registerDevice } from '../../src/platform/transport'
import { usePharmacyMobileStore } from '../../src/store/pharmacy-mobile-store'
import { Card, Screen, SectionTitle, themeStyles } from '../../src/components/ui'
import { useTheme } from '../../src/theme'

export default function PharmacyScreen() {
  const { t } = useLingui()
  const theme = useTheme()
  const styles = themeStyles(theme)
  const { data, session, hydrated, enrolled, dispatch, syncNow } = usePharmacyMobileStore()
  const [query, setQuery] = useState('')
  const [cart, setCart] = useState<Record<string, number>>({})
  const [url, setUrl] = useState('')
  const [adminToken, setAdminToken] = useState('')
  const [deviceName, setDeviceName] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const today = todayKey()
  const products = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return data.products.filter((p) => !needle || p.name.toLowerCase().includes(needle) || p.sku.toLowerCase().includes(needle))
  }, [data.products, query])
  const stockOf = useMemo(
    () =>
      (productId: string): number =>
        data.batches
          .filter((b) => b.productId === productId && !isExpired(b.expiryDate, today))
          .reduce((sum, b) => sum + batchRemaining(data.stockMovements, b.id), 0),
    [data.batches, data.stockMovements, today],
  )
  const held = data.sales.filter((s) => s.status === 'open')
  const cartLines = Object.entries(cart).filter(([, qty]) => qty > 0)

  const enroll = async () => {
    setBusy(true)
    setError('')
    try {
      const meta = await loadPharmacySyncMeta()
      const name = deviceName.trim() || 'Mobile pharmacy'
      const result = await registerDevice({ url: url.trim(), token: adminToken.trim() || undefined, deviceName: name }, data.pharmacy.id, meta.deviceId, name)
      if (!result.ok) {
        setError(result.reason === 'network' ? t`Could not reach the server. Check the URL and your connection.` : (result.message ?? t`Enrollment was refused by the server.`))
        return
      }
      const config = { url: url.trim(), token: result.registration.token, deviceName: name, clinicId: data.pharmacy.id }
      await savePharmacySyncConfig(config)
      await savePharmacySyncMeta({ ...meta, serverVersion: 0, dirty: meta.dirty })
      dispatch({ type: 'syncConfigure', url: config.url, deviceName: name, token: config.token, clinicId: config.clinicId })
    } catch {
      setError(t`Could not reach the server. Check the URL and your connection.`)
    } finally {
      setBusy(false)
    }
  }

  if (!hydrated) {
    return (
      <Screen>
        <Text style={{ color: theme.muted }}>…</Text>
      </Screen>
    )
  }

  if (!enrolled) {
    return (
      <ScrollView style={{ backgroundColor: theme.background }}>
        <Screen>
          <SectionTitle>
            <Trans>Connect pharmacy sync</Trans>
          </SectionTitle>
          <Text style={{ color: theme.muted }}>
            <Trans>The pharmacy syncs as its own device. Stock and money actions stay locked until this device is synced.</Trans>
          </Text>
          <TextInput autoCapitalize="none" autoCorrect={false} keyboardType="url" onChangeText={setUrl} placeholder="https://sync.example.com" placeholderTextColor={theme.muted} style={styles.input} value={url} />
          <TextInput autoCapitalize="none" autoCorrect={false} onChangeText={setAdminToken} placeholder={t`Administrator token (used once)`} placeholderTextColor={theme.muted} secureTextEntry style={styles.input} value={adminToken} />
          <TextInput onChangeText={setDeviceName} placeholder={t`Mobile pharmacy`} placeholderTextColor={theme.muted} style={styles.input} value={deviceName} />
          {error ? <Text style={styles.errorText}>{error}</Text> : null}
          <Pressable accessibilityRole="button" disabled={busy || !url.trim()} onPress={() => void enroll()} style={styles.primaryButton}>
            <Text style={styles.primaryButtonText}>{busy ? t`Connecting…` : t`Connect`}</Text>
          </Pressable>
        </Screen>
      </ScrollView>
    )
  }

  const holdBill = () => {
    dispatch({
      type: 'saleHold',
      kind: 'retail',
      lines: cartLines.map(([productId, quantity]) => {
        const product = data.products.find((p) => p.id === productId)
        return { productId, description: product?.name ?? productId, quantity, unitPriceMinor: product?.sellingPriceMinor ?? 0 }
      }),
      discountMinor: 0,
    })
    setCart({})
  }

  const settle = (saleId: string, totalMinor: number) => {
    dispatch({ type: 'saleSettle', saleId, payment: { method: 'cash', amountMinor: totalMinor } })
  }

  return (
    <ScrollView style={{ backgroundColor: theme.background }}>
      <Screen>
        <SectionTitle>
          <Trans>Pharmacy</Trans>
        </SectionTitle>
        <Text style={{ color: theme.muted }}>
          <Trans>Sync</Trans>: {session.syncStatus}
          {session.syncDirty ? ` · ${t`unsynced changes`}` : ''}
        </Text>
        {session.lastRejection ? <Text style={styles.errorText}>{session.lastRejection.message}</Text> : null}
        <Pressable accessibilityRole="button" onPress={syncNow} style={[styles.primaryButton, { backgroundColor: theme.card, borderWidth: 1, borderColor: theme.border }]}>
          <Text style={{ color: theme.text, fontWeight: '600' }}>
            <Trans>Sync now</Trans>
          </Text>
        </Pressable>

        <TextInput autoCapitalize="none" autoCorrect={false} onChangeText={setQuery} placeholder={t`Search products`} placeholderTextColor={theme.muted} style={styles.input} value={query} />
        <FlatList
          contentContainerStyle={{ gap: 8 }}
          data={products}
          keyExtractor={(p) => p.id}
          renderItem={({ item }) => (
            <Pressable accessibilityRole="button" onPress={() => setCart((c) => ({ ...c, [item.id]: (c[item.id] ?? 0) + 1 }))}>
              <Card>
                <Text style={{ color: theme.text, fontWeight: '600' }}>
                  {item.name} · {item.sku}
                </Text>
                <Text style={{ color: theme.muted }}>
                  {formatMoney(item.sellingPriceMinor)} · <Trans>Stock</Trans> {stockOf(item.id)}
                  {(cart[item.id] ?? 0) > 0 ? ` · +${cart[item.id]}` : ''}
                </Text>
              </Card>
            </Pressable>
          )}
          ListEmptyComponent={<Text style={{ color: theme.muted }}>{t`No products found.`}</Text>}
        />

        {cartLines.length > 0 ? (
          <Card>
            <Text style={{ color: theme.text, fontWeight: '700' }}>
              <Trans>Draft bill</Trans>
            </Text>
            {cartLines.map(([productId, qty]) => {
              const product = data.products.find((p) => p.id === productId)
              return (
                <View key={productId} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Text style={{ color: theme.text }}>
                    {product?.name ?? productId} × {qty}
                  </Text>
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <Pressable accessibilityRole="button" onPress={() => setCart((c) => ({ ...c, [productId]: Math.max(0, (c[productId] ?? 0) - 1) }))}>
                      <Text style={{ color: theme.primary, fontWeight: '700', fontSize: 18 }}>−</Text>
                    </Pressable>
                    <Pressable accessibilityRole="button" onPress={() => setCart((c) => ({ ...c, [productId]: (c[productId] ?? 0) + 1 }))}>
                      <Text style={{ color: theme.primary, fontWeight: '700', fontSize: 18 }}>+</Text>
                    </Pressable>
                  </View>
                </View>
              )
            })}
            <Pressable accessibilityRole="button" onPress={holdBill} style={styles.primaryButton}>
              <Text style={styles.primaryButtonText}>
                <Trans>Hold bill</Trans>
              </Text>
            </Pressable>
          </Card>
        ) : null}

        {held.length > 0 ? (
          <>
            <Text style={{ color: theme.text, fontWeight: '700', fontSize: 16 }}>
              <Trans>Held bills</Trans>
            </Text>
            {held.map((sale) => (
              <Card key={sale.id}>
                <Text style={{ color: theme.text }}>
                  {sale.number} · {formatMoney(sale.totalMinor)}
                </Text>
                <Pressable accessibilityRole="button" onPress={() => settle(sale.id, sale.totalMinor)} style={styles.primaryButton}>
                  <Text style={styles.primaryButtonText}>
                    <Trans>Settle (cash)</Trans>
                  </Text>
                </Pressable>
                <Pressable accessibilityRole="button" onPress={() => dispatch({ type: 'saleCancel', saleId: sale.id, reason: 'Cancelled on mobile' })}>
                  <Text style={{ color: theme.muted, textAlign: 'center' }}>
                    <Trans>Cancel bill</Trans>
                  </Text>
                </Pressable>
              </Card>
            ))}
          </>
        ) : null}
        <View style={{ height: 24 }} />
      </Screen>
    </ScrollView>
  )
}
