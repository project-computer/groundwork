using System.Text.Json.Nodes;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Navigation;
using Windows.ApplicationModel.Resources;
using VetCare.Windows.Core;

namespace VetCare.Windows.Features;

public sealed partial class PharmacyPage : Page
{
    private Store _store = null!;
    private readonly List<string> _batchIds = [];

    protected override void OnNavigatedTo(NavigationEventArgs e)
    {
        PageTitle.Text = ResourceLoader.GetForCurrentView().GetString("nav_pharmacy");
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
        var action = new JsonObject
        {
            ["type"] = "product.create",
            ["product"] = new JsonObject
            {
                ["name"] = ProductName.Text.Trim(),
                ["sku"] = Sku.Text.Trim(),
                ["unit"] = Unit.Text.Trim(),
                ["purchasePriceMinor"] = buy,
                ["sellingPriceMinor"] = sell,
            },
        };
        try
        {
            _store.ApplyPharmacyAction(action);
            _store.SetStatus("Product added.");
        }
        catch (Exception error)
        {
            _store.SetStatus($"⚠ {error.Message}");
        }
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
        if (string.IsNullOrWhiteSpace(InvoiceNumber.Text))
        {
            _store.SetStatus("⚠ Invoice number is required.");
            return;
        }
        var trackBatches = !(product["trackBatches"] is JsonValue tbv && tbv.TryGetValue<bool>(out var tb) && !tb);
        var trackExpiry = !(product["trackExpiry"] is JsonValue tev && tev.TryGetValue<bool>(out var te) && !te);
        if (trackBatches && string.IsNullOrWhiteSpace(BatchNumber.Text))
        {
            _store.SetStatus("⚠ Batch / lot number is required.");
            return;
        }
        if (trackExpiry && string.IsNullOrWhiteSpace(Expiry.Text))
        {
            _store.SetStatus("⚠ Expiry (YYYY-MM) is required.");
            return;
        }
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
        var line = new JsonObject
        {
            ["productId"] = Store.Str(product, "id"),
            ["batchNumber"] = BatchNumber.Text.Trim(),
            ["quantity"] = quantity,
            ["unitCostMinor"] = unitCost,
        };
        if (!string.IsNullOrWhiteSpace(Expiry.Text))
        {
            line["expiryDate"] = Expiry.Text.Trim();
        }
        var action = new JsonObject
        {
            ["type"] = "purchase.receive",
            ["supplierName"] = SupplierName.Text.Trim(),
            ["invoiceNumber"] = InvoiceNumber.Text.Trim(),
            ["lines"] = new JsonArray(line),
        };
        try
        {
            _store.ApplyPharmacyAction(action);
            _store.SetStatus("Stock received (FEFO batch created).");
        }
        catch (Exception error)
        {
            _store.SetStatus($"⚠ {error.Message}");
        }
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
        var action = new JsonObject
        {
            ["type"] = "sale.dispense",
            ["productId"] = Store.Str(product, "id"),
            ["quantity"] = quantity,
            ["kind"] = SellKind.SelectedIndex == 0 ? "sale" : "dispensing",
        };
        try
        {
            _store.ApplyPharmacyAction(action);
            _store.SetStatus("Stock moved (FEFO batches consumed).");
        }
        catch (Exception error)
        {
            _store.SetStatus($"⚠ {error.Message}");
        }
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
        if (!double.TryParse(AdjDelta.Text.Trim(), out var delta))
        {
            _store.SetStatus("⚠ Delta must be a number.");
            return;
        }
        var action = new JsonObject
        {
            ["type"] = "stock.adjust",
            ["batchId"] = _batchIds[index],
            ["delta"] = delta,
            ["reason"] = AdjReason.Text.Trim(),
        };
        try
        {
            _store.ApplyPharmacyAction(action);
            _store.SetStatus("Stock adjusted.");
        }
        catch (Exception error)
        {
            _store.SetStatus($"⚠ {error.Message}");
        }
        RefreshList();
    }
}
