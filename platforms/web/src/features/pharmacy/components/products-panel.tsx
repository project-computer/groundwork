import { useState } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { AddIcon } from '@solar-icons/react/linear/add'
import { AltArrowRightIcon } from '@solar-icons/react/linear/alt-arrow-right'
import { BoxIcon } from '@solar-icons/react/linear/box'
import { CartLargeIcon } from '@solar-icons/react/linear/cart-large'
import { MagnifierIcon } from '@solar-icons/react/linear/magnifier'
import { usePharmacy } from '@/app/store/pharmacy-store'
import { productAvailable, productEarliestExpiry } from '@/shared/domain/pharmacy'
import { PRODUCT_CATEGORIES, type Product, type ProductCategory } from '@/shared/domain/pharmacy-document'
import { formatMoney, formatQuantity, productCategoryLabel, todayKey } from '@/shared/lib/format'
import { Button } from '@/shared/ui/button'
import { DataTable, TableRow } from '@/shared/ui/patterns/data-table'
import { EmptyState, SearchField } from '@/shared/ui/patterns/fields'
import { Select } from '@/shared/ui/select'
import { ProductDetailDialog } from './product-detail-dialog'
import { ExpiryText, RegulatoryPill, StockPill } from './stock-badges'

type CategoryFilter = 'all' | ProductCategory

interface ProductsPanelProps {
  onAddProduct: () => void
  onEditProduct: (product: Product) => void
  onReceive: () => void
}

/** The catalog: every sellable or stock-tracked item, with its live balance. */
export const ProductsPanel = ({ onAddProduct, onEditProduct, onReceive }: ProductsPanelProps) => {
  const { data } = usePharmacy()
  const { t } = useLingui()
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<CategoryFilter>('all')
  const [detail, setDetail] = useState<Product | null>(null)
  const today = todayKey()

  const needle = query.trim().toLowerCase()
  const results = data.products
    .filter((product) => {
      if (category !== 'all' && product.category !== category) return false
      if (!needle) return true
      return (
        product.name.toLowerCase().includes(needle) ||
        product.sku.toLowerCase().includes(needle) ||
        (product.barcode?.toLowerCase().includes(needle) ?? false) ||
        (product.brand?.toLowerCase().includes(needle) ?? false) ||
        (product.activeIngredient?.toLowerCase().includes(needle) ?? false)
      )
    })
    .toSorted((a, b) => a.name.localeCompare(b.name))

  return (
    <>
      <div className="table-toolbar">
        <SearchField
          className="toolbar-search"
          name="product-search"
          value={query}
          onValueChange={setQuery}
          placeholder={t`Search by name, SKU, barcode or ingredient`}
          aria-label={t`Search products`}
        />
        <Select
          name="product-category-filter"
          className="toolbar-select"
          value={category}
          onValueChange={setCategory}
          aria-label={t`Filter by category`}
          options={[{ value: 'all', label: t`All categories` }, ...PRODUCT_CATEGORIES.map((value) => ({ value, label: productCategoryLabel[value] }))]}
        />
        <Button variant="outline" type="button" onClick={onReceive}>
          <CartLargeIcon size={16} aria-hidden /> <Trans>Receive</Trans>
        </Button>
        <Button type="button" onClick={onAddProduct}>
          <AddIcon size={16} aria-hidden /> <Trans>Add product</Trans>
        </Button>
      </div>

      <DataTable
        className="products-table"
        columns={[t`Product`, t`Category`, t`Available`, t`Price`, t`Regulatory`, t`Earliest expiry`, null]}
        isEmpty={results.length === 0}
        empty={
          data.products.length === 0 ? (
            <EmptyState
              icon={<BoxIcon size={16} />}
              title={<Trans>No products yet</Trans>}
              hint={<Trans>Add a medicine, food, accessory or supply item to start the catalog.</Trans>}
              action={
                <Button type="button" onClick={onAddProduct}>
                  <AddIcon size={16} aria-hidden /> <Trans>Add product</Trans>
                </Button>
              }
            />
          ) : (
            <EmptyState
              icon={<MagnifierIcon size={16} />}
              title={<Trans>No product matches the current search</Trans>}
              hint={<Trans>Try a different name, SKU, barcode or ingredient.</Trans>}
              action={
                <Button variant="outline" size="sm" type="button" onClick={() => {
                  setQuery('')
                  setCategory('all')
                }}>
                  <Trans>Clear search and filters</Trans>
                </Button>
              }
            />
          )
        }
      >
        {results.map((product) => (
          <TableRow key={product.id} onActivate={() => setDetail(product)}>
            <span className="cell-stack">
              <strong>{product.name}</strong>
              <span className="cell-sub mono">{product.sku}</span>
              {product.brand && <span className="cell-sub">{product.brand}</span>}
            </span>
            <span>{productCategoryLabel[product.category]}</span>
            <span className="cell-stack">
              <span>
                {formatQuantity(productAvailable(data, product.id, today))} <span className="cell-sub">{product.unit}</span>
              </span>
              <StockPill available={productAvailable(data, product.id, today)} minimumStock={product.minimumStock} />
            </span>
            <span>{formatMoney(product.sellingPriceMinor, data.pharmacy.currency)}</span>
            <span>
              <RegulatoryPill value={product.regulatory} />
            </span>
            <span>
              <ExpiryText expiry={productEarliestExpiry(data.batches, product.id)} today={today} />
            </span>
            <span className="row-actions">
              <span className="row-icon" aria-hidden>
                <AltArrowRightIcon size={16} />
              </span>
            </span>
          </TableRow>
        ))}
      </DataTable>

      {detail && (
        <ProductDetailDialog
          product={detail}
          onClose={() => setDetail(null)}
          onEdit={() => {
            onEditProduct(detail)
            setDetail(null)
          }}
          onReceive={onReceive}
        />
      )}
    </>
  )
}
