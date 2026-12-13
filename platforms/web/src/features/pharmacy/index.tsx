import { useState } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { CartLargeIcon } from '@solar-icons/react/linear/cart-large'
import type { Product } from '@/shared/domain/pharmacy-document'
import { Button } from '@/shared/ui/button'
import { PageHeader } from '@/shared/ui/patterns/fields'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/shared/ui/tabs'
import { BillingPanel } from './components/billing-panel'
import { CompliancePanel } from './components/compliance-panel'
import { DispensingPanel } from './components/dispensing-panel'
import { InventoryPanel } from './components/inventory-panel'
import { PharmacyOverview } from './components/pharmacy-overview'
import { PaymentMethodsPanel } from './components/payment-methods-panel'
import { PharmacyIdentityPanel } from './components/pharmacy-identity-panel'
import { PharmacyStatusBanner } from './components/pharmacy-status-banner'
import { PharmacySyncPanel } from './components/pharmacy-sync-panel'
import { PosPanel } from './components/pos-panel'
import { ProductDialog } from './components/product-dialog'
import { ProductsPanel } from './components/products-panel'
import { PurchasingPanel } from './components/purchasing-panel'
import { ReceiveStockDialog } from './components/receive-stock-dialog'
import { ReportsPanel } from './components/reports-panel'
import { SuppliersPanel } from './components/suppliers-panel'

type PharmacyTab = 'overview' | 'pos' | 'inventory' | 'products' | 'dispensing' | 'billing' | 'purchasing' | 'suppliers' | 'reports' | 'compliance' | 'settings'

/**
 * The pharmacy workspace. One shared catalog and stock ledger with the clinic,
 * laid out as a landing overview plus the operational surfaces: the counter,
 * stock, dispensing, billing, purchasing, reports and records.
 */
export const PharmacyView = () => {
  const { t } = useLingui()
  const [tab, setTab] = useState<PharmacyTab>('overview')
  const [productDialog, setProductDialog] = useState<Product | 'new' | null>(null)
  const [receiving, setReceiving] = useState(false)

  return (
    <>
      <PageHeader
        title={t`Pharmacy`}
        description={t`The shared catalog and stock ledger behind the clinic counter and the pharmacy store.`}
        action={
          <Button type="button" onClick={() => setTab('pos')}>
            <CartLargeIcon size={16} aria-hidden /> <Trans>New sale</Trans>
          </Button>
        }
      />
      <PharmacyStatusBanner />
      <Tabs value={tab} onValueChange={(value) => setTab(value as PharmacyTab)}>
        <TabsList variant="line" className="pharmacy-tabs" aria-label={t`Pharmacy sections`}>
          <TabsTrigger value="overview">{t`Overview`}</TabsTrigger>
          <TabsTrigger value="pos">{t`POS`}</TabsTrigger>
          <TabsTrigger value="inventory">{t`Inventory`}</TabsTrigger>
          <TabsTrigger value="products">{t`Products`}</TabsTrigger>
          <TabsTrigger value="dispensing">{t`Dispensing`}</TabsTrigger>
          <TabsTrigger value="billing">{t`Billing`}</TabsTrigger>
          <TabsTrigger value="purchasing">{t`Purchasing`}</TabsTrigger>
          <TabsTrigger value="suppliers">{t`Suppliers`}</TabsTrigger>
          <TabsTrigger value="reports">{t`Reports`}</TabsTrigger>
          <TabsTrigger value="compliance">{t`Compliance`}</TabsTrigger>
          <TabsTrigger value="settings">{t`Settings`}</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="flex flex-col gap-[18px] pt-2">
          <PharmacyOverview
            onAddProduct={() => setProductDialog('new')}
            onReceive={() => setReceiving(true)}
            onOpenTab={(next) => setTab(next)}
          />
        </TabsContent>
        <TabsContent value="pos" className="flex flex-col gap-[18px] pt-2">
          <PosPanel />
        </TabsContent>
        <TabsContent value="inventory" className="flex flex-col gap-[18px] pt-2">
          <InventoryPanel onReceive={() => setReceiving(true)} />
        </TabsContent>
        <TabsContent value="products" className="flex flex-col gap-[18px] pt-2">
          <ProductsPanel onAddProduct={() => setProductDialog('new')} onEditProduct={setProductDialog} onReceive={() => setReceiving(true)} />
        </TabsContent>
        <TabsContent value="dispensing" className="flex flex-col gap-[18px] pt-2">
          <DispensingPanel />
        </TabsContent>
        <TabsContent value="billing" className="flex flex-col gap-[18px] pt-2">
          <BillingPanel />
        </TabsContent>
        <TabsContent value="purchasing" className="flex flex-col gap-[18px] pt-2">
          <PurchasingPanel onReceive={() => setReceiving(true)} />
        </TabsContent>
        <TabsContent value="suppliers" className="flex flex-col gap-[18px] pt-2">
          <SuppliersPanel />
        </TabsContent>
        <TabsContent value="reports" className="flex flex-col gap-[18px] pt-2">
          <ReportsPanel />
        </TabsContent>
        <TabsContent value="compliance" className="flex flex-col gap-[18px] pt-2">
          <CompliancePanel />
        </TabsContent>
        <TabsContent value="settings" className="flex flex-col gap-[18px] pt-2">
          <PharmacyIdentityPanel />
          <PaymentMethodsPanel />
          <PharmacySyncPanel />
        </TabsContent>
      </Tabs>

      {productDialog !== null && <ProductDialog product={productDialog === 'new' ? undefined : productDialog} onClose={() => setProductDialog(null)} />}
      {receiving && <ReceiveStockDialog onClose={() => setReceiving(false)} />}
    </>
  )
}
