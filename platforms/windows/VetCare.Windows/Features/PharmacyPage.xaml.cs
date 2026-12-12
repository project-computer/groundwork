using System.Text.Json.Nodes;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Navigation;
using VetCare.Windows.Core;

namespace VetCare.Windows.Features;

public sealed partial class PharmacyPage : Page
{
    private Store _store = null!;
    private readonly List<string> _batchIds = [];

    protected override void OnNavigatedTo(NavigationEventArgs e)
    {
        _store = (Store)e.Parameter;
        RefreshList();
    }

    private List<JsonObject> Products()
    {
        var products = new List<JsonObject>();
        foreach (var node in Store.Records(_store.Pharmacy, "products"))
        {
            products.Add(node!.AsObject());
        }
        return products;
    }

    private double StockOf(string productId)
    {
        var total = 0.0;
        foreach (var node in Store.Records(_store.Pharmacy, "batches"))
        {
            var batch = node!.AsObject();
            if (Store.Str(batch, "productId") == productId)
            {
                double qty;
                try
                {
                    qty = _store.Engine.BatchQuantity(_store.Pharmacy, Store.Str(batch, "id"));
                }
                catch
                {
                    qty = 0; // display only; adjust/dispense surface errors
                }
                total += qty;
            }
        }
        return total;
    }

    private void RefreshList()
    {
        var products = Products();
        ProductList.ItemsSource = products.Select(p =>
        {
            var stock = StockOf(Store.Str(p, "id"));
            var minimum = p["minimumStock"]?.GetValue<int>() ?? 0;
            return $"{Store.Str(p, "name")} · SKU {Store.Str(p, "sku")} · stock {stock} {Store.Str(p, "unit")}" +
                (stock <= minimum ? " · low stock" : "");
        }).ToList();
        var names = products.Select(p => Store.Str(p, "name")).ToList();
        ReceiveProduct.ItemsSource = names;
        SellProduct.ItemsSource = names;
        if (names.Count > 0)
        {
            ReceiveProduct.SelectedIndex = 0;
            SellProduct.SelectedIndex = 0;
        }
        _batchIds.Clear();
        var batchLabels = new List<string>();
        foreach (var node in Store.Records(_store.Pharmacy, "batches"))
        {
            var batch = node!.AsObject();
            _batchIds.Add(Store.Str(batch, "id"));
            var productName = "";
            foreach (var product in products)
            {
                if (Store.Str(product, "id") == Store.Str(batch, "productId"))
                {
                    productName = Store.Str(product, "name");
                }
            }
            batchLabels.Add($"{productName} · batch {Store.Str(batch, "batchNumber")} · {_store.Engine.BatchQuantity(_store.Pharmacy, Store.Str(batch, "id"))}");
        }
        BatchPicker.ItemsSource = batchLabels;
        if (batchLabels.Count > 0)
        {
            BatchPicker.SelectedIndex = 0;
        }
    }

    private void AddProduct_Click(object sender, RoutedEventArgs e)
    {
        if (!Store.TryBahtToMinor(BuyText.Text, out var buy) || !Store.TryBahtToMinor(SellText.Text, out var sell))
        {
            _store.SetStatus("⚠ Prices must be amounts in THB.");
            return;
        }
        var doc = _store.Pharmacy;
        var productId = Store.NewId();
        var products = Store.Records(doc, "products");
        products.Add(new JsonObject
        {
            ["id"] = productId,
            ["name"] = ProductName.Text.Trim(),
            ["sku"] = Sku.Text.Trim(),
            ["category"] = "general_retail",
            ["type"] = "retail",
            ["regulatory"] = "unclassified",
            ["unit"] = Unit.Text.Trim(),
            ["purchasePriceMinor"] = buy,
            ["sellingPriceMinor"] = sell,
            ["trackBatches"] = true,
            ["trackExpiry"] = true,
            ["minimumStock"] = 0,
            ["version"] = 1,
        });
        Store.SetRecords(doc, "products", products);
        Store.AddAudit(doc, "product.create", "Product", productId, "Added product");
        _store.SavePharmacy();
        _store.SetStatus("Product added.");
        RefreshList();
    }

    private void Receive_Click(object sender, RoutedEventArgs e)
    {
        var products = Products();
        if (ReceiveProduct.SelectedIndex < 0 || ReceiveProduct.SelectedIndex >= products.Count)
        {
            _store.SetStatus("⚠ Add a product first.");
            return;
        }
        var product = products[ReceiveProduct.SelectedIndex];
        if (!double.TryParse(ReceiveQty.Text.Trim(), out var quantity) || quantity <= 0)
        {
            _store.SetStatus("⚠ Quantity must be a positive number.");
            return;
        }
        if (!Store.TryBahtToMinor(UnitCostText.Text, out var unitCost))
        {
            _store.SetStatus("⚠ Unit cost must be an amount in THB.");
            return;
        }
        var doc = _store.Pharmacy;
        var suppliers = Store.Records(doc, "suppliers");
        var supplierId = "";
        if (!string.IsNullOrWhiteSpace(SupplierName.Text))
        {
            foreach (var node in suppliers)
            {
                var supplier = node!.AsObject();
                if (Store.Str(supplier, "name") == SupplierName.Text.Trim())
                {
                    supplierId = Store.Str(supplier, "id");
                }
            }
            if (supplierId.Length == 0)
            {
                supplierId = Store.NewId();
                suppliers.Add(new JsonObject
                {
                    ["id"] = supplierId,
                    ["name"] = SupplierName.Text.Trim(),
                    ["version"] = 1,
                });
                Store.SetRecords(doc, "suppliers", suppliers);
            }
        }
        var purchaseId = Store.NewId();
        var batchId = Store.NewId();
        var batch = new JsonObject
        {
            ["id"] = batchId,
            ["productId"] = Store.Str(product, "id"),
            ["batchNumber"] = BatchNumber.Text.Trim(),
            ["receivedAt"] = Store.NowIso(),
            ["unitCostMinor"] = unitCost,
            ["purchaseId"] = purchaseId,
            ["version"] = 1,
        };
        if (!string.IsNullOrWhiteSpace(Expiry.Text))
        {
            batch["expiryDate"] = Expiry.Text.Trim();
        }
        var batches = Store.Records(doc, "batches");
        batches.Add(batch);
        Store.SetRecords(doc, "batches", batches);
        var purchases = Store.Records(doc, "purchases");
        purchases.Add(new JsonObject
        {
            ["id"] = purchaseId,
            ["supplierId"] = supplierId,
            ["invoiceNumber"] = "",
            ["receivedAt"] = Store.NowIso(),
            ["lines"] = new JsonArray(new JsonObject
            {
                ["productId"] = Store.Str(product, "id"),
                ["batchId"] = batchId,
                ["quantity"] = quantity,
                ["unitCostMinor"] = unitCost,
            }),
            ["version"] = 1,
        });
        Store.SetRecords(doc, "purchases", purchases);
        var movements = Store.Records(doc, "stockMovements");
        movements.Add(new JsonObject
        {
            ["id"] = Store.NewId(),
            ["productId"] = Store.Str(product, "id"),
            ["batchId"] = batchId,
            ["type"] = "purchase_received",
            ["quantityDelta"] = quantity,
            ["occurredAt"] = Store.NowIso(),
            ["sourceType"] = "purchase",
            ["sourceId"] = purchaseId,
            ["version"] = 1,
        });
        Store.SetRecords(doc, "stockMovements", movements);
        Store.AddAudit(doc, "purchase.receive", "Purchase", purchaseId, "Received stock");
        _store.SavePharmacy();
        _store.SetStatus("Stock received (FEFO batch created).");
        RefreshList();
    }

    private void Sell_Click(object sender, RoutedEventArgs e)
    {
        var products = Products();
        if (SellProduct.SelectedIndex < 0 || SellProduct.SelectedIndex >= products.Count)
        {
            _store.SetStatus("⚠ Add a product first.");
            return;
        }
        var product = products[SellProduct.SelectedIndex];
        if (!double.TryParse(SellQty.Text.Trim(), out var quantity) || quantity <= 0)
        {
            _store.SetStatus("⚠ Quantity must be a positive number.");
            return;
        }
        JsonArray allocations;
        try
        {
            allocations = _store.Engine.AllocateFefo(_store.Pharmacy, Store.Str(product, "id"), quantity);
        }
        catch (Exception error)
        {
            _store.SetStatus($"⚠ {error.Message}");
            return;
        }
        var (movementType, sourceType) = SellKind.SelectedIndex == 0
            ? ("retail_sale", "sale")
            : ("clinical_dispensing", "dispensing");
        var doc = _store.Pharmacy;
        var movements = Store.Records(doc, "stockMovements");
        var sourceId = Store.NewId();
        foreach (var node in allocations)
        {
            var allocation = node!.AsObject();
            movements.Add(new JsonObject
            {
                ["id"] = Store.NewId(),
                ["productId"] = Store.Str(product, "id"),
                ["batchId"] = Store.Str(allocation, "batchId"),
                ["type"] = movementType,
                ["quantityDelta"] = -(allocation["quantity"]?.GetValue<double>() ?? 0),
                ["occurredAt"] = Store.NowIso(),
                ["sourceType"] = sourceType,
                ["sourceId"] = sourceId,
                ["version"] = 1,
            });
        }
        Store.SetRecords(doc, "stockMovements", movements);
        Store.AddAudit(doc, "stock.dispense", "Product", Store.Str(product, "id"), "Sold/dispensed stock");
        _store.SavePharmacy();
        _store.SetStatus("Stock moved (FEFO batches consumed).");
        RefreshList();
    }

    private void Adjust_Click(object sender, RoutedEventArgs e)
    {
        var index = BatchPicker.SelectedIndex;
        if (index < 0 || index >= _batchIds.Count)
        {
            _store.SetStatus("⚠ Receive stock into a batch first.");
            return;
        }
        var batchId = _batchIds[index];
        if (!double.TryParse(AdjDelta.Text.Trim(), out var delta))
        {
            _store.SetStatus("⚠ Delta must be a number.");
            return;
        }
        var doc = _store.Pharmacy;
        var productId = "";
        foreach (var node in Store.Records(doc, "batches"))
        {
            var batch = node!.AsObject();
            if (Store.Str(batch, "id") == batchId)
            {
                productId = Store.Str(batch, "productId");
            }
        }
        double current;
        try
        {
            current = _store.Engine.BatchQuantity(doc, batchId);
        }
        catch (Exception error)
        {
            _store.SetStatus($"⚠ {error.Message}");
            return;
        }
        if (current + delta < 0)
        {
            _store.SetStatus("⚠ Adjustment would drive this batch below zero.");
            return;
        }
        var movementId = Store.NewId();
        var movements = Store.Records(doc, "stockMovements");
        movements.Add(new JsonObject
        {
            ["id"] = movementId,
            ["productId"] = productId,
            ["batchId"] = batchId,
            ["type"] = "stock_count",
            ["quantityDelta"] = delta,
            ["occurredAt"] = Store.NowIso(),
            ["sourceType"] = "adjustment",
            ["sourceId"] = movementId,
            ["reason"] = AdjReason.Text.Trim(),
            ["version"] = 1,
        });
        Store.SetRecords(doc, "stockMovements", movements);
        Store.AddAudit(doc, "stock.adjust", "Batch", batchId, "Adjusted stock");
        _store.SavePharmacy();
        _store.SetStatus("Stock adjusted.");
        RefreshList();
    }
}
