using System.Globalization;
using System.Text;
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
    private readonly List<string> _posProductIds = [];
    private readonly List<string> _posNames = [];
    private readonly List<double> _posQuantities = [];
    private readonly List<long> _posUnitPrices = [];
    private readonly List<JsonObject> _sales = [];
    private readonly List<JsonObject> _suppliers = [];
    private string _supplierId = "";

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

    private static string SafeStr(JsonObject record, string key)
    {
        var node = record[key];
        if (node is null)
        {
            return "";
        }
        try
        {
            return node.GetValue<string>() ?? "";
        }
        catch
        {
            return "";
        }
    }

    private static double NumValue(JsonObject record, string key)
    {
        var node = record[key];
        if (node is null)
        {
            return 0;
        }
        try
        {
            return node.GetValue<double>();
        }
        catch
        {
            return 0;
        }
    }

    private static long NumMinor(JsonObject record, string key) =>
        (long)Math.Round(NumValue(record, key));

    private static string FormatBaht(long minor) =>
        "THB " + (minor / 100.0).ToString("0.00", CultureInfo.InvariantCulture);

    private static string FormatQty(double value) =>
        value.ToString("0.##", CultureInfo.InvariantCulture);

    private static string SaleDayKey(string iso)
    {
        var trimmed = iso.Trim();
        DateTimeOffset parsed;
        if (DateTimeOffset.TryParse(trimmed, CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind, out parsed))
        {
            return parsed.ToLocalTime().ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        }
        return trimmed.Length >= 10 ? trimmed.Substring(0, 10) : trimmed;
    }

    private static double RemainingFrom(Dictionary<string, double> remainingByBatch, string batchId)
    {
        double value;
        return remainingByBatch.TryGetValue(batchId, out value) ? value : 0;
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

    private void RefreshSuppliers()
    {
        _suppliers.Clear();
        foreach (var node in Store.Records(_store.Pharmacy, "suppliers"))
        {
            _suppliers.Add(node!.AsObject());
        }
        SupplierList.ItemsSource = _suppliers.Select(supplier =>
        {
            var contact = new List<string>();
            if (!string.IsNullOrWhiteSpace(Store.Str(supplier, "phone"))) contact.Add(Store.Str(supplier, "phone"));
            if (!string.IsNullOrWhiteSpace(Store.Str(supplier, "email"))) contact.Add(Store.Str(supplier, "email"));
            var suffix = contact.Count > 0 ? " · " + string.Join(" · ", contact) : "";
            return Store.Str(supplier, "name") + suffix;
        }).ToList();
    }

    private void SupplierList_SelectionChanged(object sender, SelectionChangedEventArgs e)
    {
        var index = SupplierList.SelectedIndex;
        if (index < 0 || index >= _suppliers.Count)
        {
            return;
        }
        var supplier = _suppliers[index];
        _supplierId = Store.Str(supplier, "id");
        SupplierNameBox.Text = Store.Str(supplier, "name");
        SupplierPhone.Text = Store.Str(supplier, "phone");
        SupplierEmail.Text = Store.Str(supplier, "email");
        SupplierAddress.Text = Store.Str(supplier, "address");
    }

    private void SaveSupplier_Click(object sender, RoutedEventArgs e)
    {
        if (string.IsNullOrWhiteSpace(SupplierNameBox.Text))
        {
            _store.SetStatus("⚠ Supplier name is required.");
            return;
        }
        var supplier = new JsonObject
        {
            ["name"] = SupplierNameBox.Text.Trim(),
            ["phone"] = SupplierPhone.Text.Trim(),
            ["email"] = SupplierEmail.Text.Trim(),
            ["address"] = SupplierAddress.Text.Trim(),
        };
        if (!string.IsNullOrWhiteSpace(_supplierId))
        {
            supplier["id"] = _supplierId;
        }
        var action = new JsonObject
        {
            ["type"] = "supplier.upsert",
            ["supplier"] = supplier,
        };
        try
        {
            _store.ApplyPharmacyAction(action);
            _store.SetStatus("Supplier saved.");
            _supplierId = "";
            SupplierNameBox.Text = "";
            SupplierPhone.Text = "";
            SupplierEmail.Text = "";
            SupplierAddress.Text = "";
        }
        catch (Exception error)
        {
            _store.SetStatus($"⚠ {error.Message}");
        }
        RefreshList();
    }

    private void RefreshList()
    {
        RefreshSuppliers();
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
        POSProduct.ItemsSource = names;
        if (names.Count > 0)
        {
            ReceiveProduct.SelectedIndex = 0;
            SellProduct.SelectedIndex = 0;
            POSProduct.SelectedIndex = 0;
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
        RefreshSalesAndReports();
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

    private void UpdateCartDisplay()
    {
        var items = new List<string>();
        var subtotal = 0L;
        for (var i = 0; i < _posProductIds.Count; i++)
        {
            var lineTotal = (long)Math.Round(_posQuantities[i] * _posUnitPrices[i]);
            subtotal += lineTotal;
            items.Add($"{_posNames[i]} ×{FormatQty(_posQuantities[i])} — {FormatBaht(lineTotal)}");
        }
        POSCart.ItemsSource = items;
        var discountMinor = 0L;
        if (!string.IsNullOrWhiteSpace(POSDiscount.Text) && Store.TryBahtToMinor(POSDiscount.Text, out var parsed))
        {
            discountMinor = parsed;
        }
        POSTotalText.Text = $"Total: {FormatBaht(subtotal - discountMinor)}";
    }

    private void AddToCart_Click(object sender, RoutedEventArgs e)
    {
        var products = Products();
        if (POSProduct.SelectedIndex < 0 || POSProduct.SelectedIndex >= products.Count)
        {
            _store.SetStatus("⚠ Add a product first.");
            return;
        }
        if (!double.TryParse(POSQty.Text.Trim(), out var quantity) || quantity <= 0)
        {
            _store.SetStatus("⚠ Quantity must be a positive number.");
            return;
        }
        var product = products[POSProduct.SelectedIndex];
        var productId = SafeStr(product, "id");
        var existingIndex = _posProductIds.IndexOf(productId);
        if (existingIndex >= 0)
        {
            _posQuantities[existingIndex] += quantity;
        }
        else
        {
            _posProductIds.Add(productId);
            _posNames.Add(SafeStr(product, "name"));
            _posQuantities.Add(quantity);
            _posUnitPrices.Add(NumMinor(product, "sellingPriceMinor"));
        }
        UpdateCartDisplay();
    }

    private void RemoveLine_Click(object sender, RoutedEventArgs e)
    {
        var index = POSCart.SelectedIndex;
        if (index < 0 || index >= _posProductIds.Count)
        {
            _store.SetStatus("⚠ Select a cart line first.");
            return;
        }
        _posProductIds.RemoveAt(index);
        _posNames.RemoveAt(index);
        _posQuantities.RemoveAt(index);
        _posUnitPrices.RemoveAt(index);
        UpdateCartDisplay();
    }

    private void PosDiscount_TextChanged(object sender, TextChangedEventArgs e)
    {
        UpdateCartDisplay();
    }

    private void Charge_Click(object sender, RoutedEventArgs e)
    {
        if (_posProductIds.Count == 0)
        {
            _store.SetStatus("⚠ Add a product to the cart first.");
            return;
        }
        var discountMinor = 0L;
        if (!string.IsNullOrWhiteSpace(POSDiscount.Text))
        {
            if (!Store.TryBahtToMinor(POSDiscount.Text, out discountMinor))
            {
                _store.SetStatus("⚠ Discount must be an amount in THB.");
                return;
            }
        }
        var subtotal = 0L;
        var lines = new JsonArray();
        for (var i = 0; i < _posProductIds.Count; i++)
        {
            subtotal += (long)Math.Round(_posQuantities[i] * _posUnitPrices[i]);
            lines.Add(new JsonObject
            {
                ["productId"] = _posProductIds[i],
                ["description"] = _posNames[i],
                ["quantity"] = _posQuantities[i],
                ["unitPriceMinor"] = _posUnitPrices[i],
            });
        }
        if (discountMinor < 0 || discountMinor > subtotal)
        {
            _store.SetStatus("⚠ The discount must be between zero and the subtotal.");
            return;
        }
        var total = subtotal - discountMinor;
        var methods = new[] { "cash", "bank_transfer", "qr", "card", "other" };
        var methodIndex = POSMethod.SelectedIndex;
        if (methodIndex < 0 || methodIndex >= methods.Length)
        {
            methodIndex = 0;
        }
        var action = new JsonObject
        {
            ["type"] = "sale.create",
            ["kind"] = "retail",
            ["lines"] = lines,
            ["discountMinor"] = discountMinor,
            ["payment"] = new JsonObject
            {
                ["method"] = methods[methodIndex],
                ["amountMinor"] = total,
            },
        };
        try
        {
            _store.ApplyPharmacyAction(action);
            _store.SetStatus($"Sale recorded — {FormatBaht(total)}.");
            _posProductIds.Clear();
            _posNames.Clear();
            _posQuantities.Clear();
            _posUnitPrices.Clear();
            POSDiscount.Text = "";
            UpdateCartDisplay();
        }
        catch (Exception error)
        {
            _store.SetStatus($"⚠ {error.Message}");
        }
        RefreshList();
    }

    private void RefreshSalesAndReports()
    {
        _sales.Clear();
        foreach (var node in Store.Records(_store.Pharmacy, "sales"))
        {
            _sales.Add(node!.AsObject());
        }
        _sales.Sort((a, b) => string.CompareOrdinal(SafeStr(b, "createdAt"), SafeStr(a, "createdAt")));
        var refundedBySale = new Dictionary<string, long>();
        foreach (var node in Store.Records(_store.Pharmacy, "refunds"))
        {
            var refund = node!.AsObject();
            var saleId = SafeStr(refund, "saleId");
            var amount = NumMinor(refund, "amountMinor");
            long existing;
            if (refundedBySale.TryGetValue(saleId, out existing))
            {
                refundedBySale[saleId] = existing + amount;
            }
            else
            {
                refundedBySale[saleId] = amount;
            }
        }
        var todayKey = DateTime.Now.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        var todaySalesCount = 0;
        var todaySalesTotal = 0L;
        var allTimeTotal = 0L;
        var saleItems = new List<string>();
        foreach (var sale in _sales)
        {
            var total = NumMinor(sale, "totalMinor");
            var status = SafeStr(sale, "status");
            if (status == "paid")
            {
                allTimeTotal += total;
                if (SaleDayKey(SafeStr(sale, "createdAt")) == todayKey)
                {
                    todaySalesCount++;
                    todaySalesTotal += total;
                }
            }
            var number = SafeStr(sale, "number");
            if (number.Length == 0)
            {
                number = SafeStr(sale, "id");
            }
            var item = $"{number} · {SafeStr(sale, "createdAt")} · {FormatBaht(total)} · {status}";
            long refunded;
            if (refundedBySale.TryGetValue(SafeStr(sale, "id"), out refunded) && refunded > 0)
            {
                item += $" · refunded {FormatBaht(refunded)}";
            }
            var customer = SafeStr(sale, "customerName");
            if (customer.Length > 0)
            {
                item += $" · {customer}";
            }
            saleItems.Add(item);
        }
        SalesList.ItemsSource = saleItems;
        var purchasesTotal = 0L;
        foreach (var node in Store.Records(_store.Pharmacy, "purchases"))
        {
            purchasesTotal += NumMinor(node!.AsObject(), "totalMinor");
        }
        var products = Products();
        var productNameById = new Dictionary<string, string>();
        var availableByProduct = new Dictionary<string, double>();
        foreach (var product in products)
        {
            productNameById[SafeStr(product, "id")] = SafeStr(product, "name");
            availableByProduct[SafeStr(product, "id")] = 0;
        }
        var remainingByBatch = new Dictionary<string, double>();
        foreach (var node in Store.Records(_store.Pharmacy, "stockMovements"))
        {
            var movement = node!.AsObject();
            var batchId = SafeStr(movement, "batchId");
            var delta = NumValue(movement, "quantityDelta");
            double existing;
            if (remainingByBatch.TryGetValue(batchId, out existing))
            {
                remainingByBatch[batchId] = existing + delta;
            }
            else
            {
                remainingByBatch[batchId] = delta;
            }
        }
        var currentMonth = DateTime.Now.ToString("yyyy-MM", CultureInfo.InvariantCulture);
        var cutoffMonth = DateTime.Now.AddMonths(3).ToString("yyyy-MM", CultureInfo.InvariantCulture);
        var batches = new List<JsonObject>();
        foreach (var node in Store.Records(_store.Pharmacy, "batches"))
        {
            batches.Add(node!.AsObject());
        }
        var stockValueMinor = 0L;
        foreach (var batch in batches)
        {
            var remaining = RemainingFrom(remainingByBatch, SafeStr(batch, "id"));
            if (remaining > 0)
            {
                stockValueMinor += (long)Math.Round(remaining * NumValue(batch, "unitCostMinor"));
            }
            var expiry = SafeStr(batch, "expiryDate");
            var expiryMonth = expiry.Length >= 7 ? expiry.Substring(0, 7) : expiry;
            var expired = expiryMonth.Length == 7 && string.CompareOrdinal(expiryMonth, currentMonth) < 0;
            if (!expired)
            {
                var productId = SafeStr(batch, "productId");
                double available;
                if (availableByProduct.TryGetValue(productId, out available))
                {
                    availableByProduct[productId] = available + remaining;
                }
            }
        }
        var lowLines = new List<string>();
        foreach (var product in products)
        {
            var productId = SafeStr(product, "id");
            var available = RemainingFrom(availableByProduct, productId);
            var minimum = NumValue(product, "minimumStock");
            if (available <= minimum)
            {
                lowLines.Add($"{SafeStr(product, "name")} — {FormatQty(available)} {SafeStr(product, "unit")} left · minimum {FormatQty(minimum)}");
            }
        }
        batches.Sort((a, b) => string.CompareOrdinal(SafeStr(a, "expiryDate"), SafeStr(b, "expiryDate")));
        var expiringLines = new List<string>();
        var expiredLines = new List<string>();
        foreach (var batch in batches)
        {
            var remaining = RemainingFrom(remainingByBatch, SafeStr(batch, "id"));
            if (remaining <= 0)
            {
                continue;
            }
            var expiry = SafeStr(batch, "expiryDate");
            if (expiry.Length < 7)
            {
                continue;
            }
            var expiryMonth = expiry.Substring(0, 7);
            var productName = "";
            string foundName;
            if (productNameById.TryGetValue(SafeStr(batch, "productId"), out foundName))
            {
                productName = foundName;
            }
            if (productName.Length == 0)
            {
                productName = SafeStr(batch, "batchNumber");
            }
            var label = $"{productName} · batch {SafeStr(batch, "batchNumber")} · expires {expiry} · {FormatQty(remaining)} left";
            if (string.CompareOrdinal(expiryMonth, currentMonth) < 0)
            {
                expiredLines.Add(label);
            }
            else if (string.CompareOrdinal(expiryMonth, cutoffMonth) <= 0)
            {
                expiringLines.Add(label);
            }
        }
        SalesTodayText.Text = $"Sales today: {todaySalesCount} paid · {FormatBaht(todaySalesTotal)}";
        SalesAllTimeText.Text = $"Sales all-time: {FormatBaht(allTimeTotal)}";
        PurchasesText.Text = $"Purchases total: {FormatBaht(purchasesTotal)}";
        StockValueText.Text = $"Stock value: {FormatBaht(stockValueMinor)}";
        LowStockText.Text = lowLines.Count == 0
            ? "Low stock: none — everything is above its minimum."
            : "Low stock:\n" + string.Join("\n", lowLines);
        ExpiringText.Text = expiringLines.Count == 0
            ? "Expiring within 90 days: none — no batch is near expiry."
            : "Expiring within 90 days:\n" + string.Join("\n", expiringLines);
        ExpiredText.Text = expiredLines.Count == 0
            ? "Expired batches: none."
            : "Expired batches:\n" + string.Join("\n", expiredLines);
    }

    private string BuildReceiptText(JsonObject sale)
    {
        var number = SafeStr(sale, "number");
        if (number.Length == 0)
        {
            number = SafeStr(sale, "id");
        }
        var builder = new StringBuilder();
        builder.AppendLine($"Sale {number}");
        builder.AppendLine($"Date: {SafeStr(sale, "createdAt")}");
        builder.AppendLine($"Status: {SafeStr(sale, "status")} · Kind: {SafeStr(sale, "kind")}");
        var customer = SafeStr(sale, "customerName");
        if (customer.Length > 0)
        {
            builder.AppendLine($"Customer: {customer}");
        }
        builder.AppendLine("Lines:");
        var subtotal = 0L;
        if (sale["lines"] is JsonArray saleLines)
        {
            foreach (var node in saleLines)
            {
                var line = node!.AsObject();
                var quantity = NumValue(line, "quantity");
                var unitPrice = NumMinor(line, "unitPriceMinor");
                var lineTotal = (long)Math.Round(quantity * unitPrice);
                subtotal += lineTotal;
                builder.AppendLine($"- {SafeStr(line, "description")} ×{FormatQty(quantity)} @ {FormatBaht(unitPrice)} — {FormatBaht(lineTotal)}");
            }
        }
        var discount = NumMinor(sale, "discountMinor");
        var total = sale["totalMinor"] is null ? subtotal - discount : NumMinor(sale, "totalMinor");
        builder.AppendLine($"Subtotal: {FormatBaht(subtotal)}");
        builder.AppendLine($"Discount: -{FormatBaht(discount)}");
        builder.AppendLine($"Total: {FormatBaht(total)}");
        var paid = 0L;
        var paymentLines = new List<string>();
        if (sale["payments"] is JsonArray payments)
        {
            foreach (var node in payments)
            {
                var payment = node!.AsObject();
                var amount = NumMinor(payment, "amountMinor");
                if (SafeStr(payment, "status") != "reversed")
                {
                    paid += amount;
                }
                var paymentLine = $"- {SafeStr(payment, "method")} — {FormatBaht(amount)} · {SafeStr(payment, "paidAt")}";
                var reference = SafeStr(payment, "reference");
                if (reference.Length > 0)
                {
                    paymentLine += $" · {reference}";
                }
                paymentLines.Add(paymentLine);
            }
        }
        builder.AppendLine($"Paid: {FormatBaht(paid)}");
        if (paymentLines.Count > 0)
        {
            builder.AppendLine("Payments:");
            foreach (var paymentLine in paymentLines)
            {
                builder.AppendLine(paymentLine);
            }
        }
        if (paid > total)
        {
            builder.AppendLine($"Change: {FormatBaht(paid - total)}");
        }
        var refundLines = new List<string>();
        foreach (var node in Store.Records(_store.Pharmacy, "refunds"))
        {
            var refund = node!.AsObject();
            if (SafeStr(refund, "saleId") != SafeStr(sale, "id"))
            {
                continue;
            }
            refundLines.Add($"- {SafeStr(refund, "reason")} — -{FormatBaht(NumMinor(refund, "amountMinor"))} · {SafeStr(refund, "refundedAt")}");
        }
        if (refundLines.Count > 0)
        {
            builder.AppendLine("Refunds:");
            foreach (var refundLine in refundLines)
            {
                builder.AppendLine(refundLine);
            }
        }
        return builder.ToString();
    }

    private async void ViewReceipt_Click(object sender, RoutedEventArgs e)
    {
        var index = SalesList.SelectedIndex;
        if (index < 0 || index >= _sales.Count)
        {
            _store.SetStatus("⚠ Select a sale first.");
            return;
        }
        var sale = _sales[index];
        var number = SafeStr(sale, "number");
        if (number.Length == 0)
        {
            number = SafeStr(sale, "id");
        }
        var dialog = new ContentDialog();
        dialog.Title = $"Sale {number}";
        var body = new TextBlock();
        body.Text = BuildReceiptText(sale);
        body.TextWrapping = TextWrapping.Wrap;
        var scroll = new ScrollViewer();
        scroll.Content = body;
        scroll.MaxHeight = 400;
        dialog.Content = scroll;
        dialog.PrimaryButtonText = "Close";
        dialog.XamlRoot = XamlRoot;
        await dialog.ShowAsync();
    }
}
