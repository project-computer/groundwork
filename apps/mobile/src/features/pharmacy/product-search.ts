import type { Product } from '@groundwork/clinic-core'

export const searchProducts = (products: Product[], query: string): Product[] => {
  const needle = query.trim().toLowerCase()
  return products
    .filter(
      (product) =>
        !needle ||
        product.name.toLowerCase().includes(needle) ||
        product.sku.toLowerCase().includes(needle) ||
        (product.barcode?.toLowerCase().includes(needle) ?? false),
    )
    .toSorted((a, b) => a.name.localeCompare(b.name))
}
