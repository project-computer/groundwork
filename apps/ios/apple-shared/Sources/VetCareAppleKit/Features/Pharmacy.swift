import SwiftUI

public struct PharmacyView: View {
    @ObservedObject var store: VetCareStore

    public init(store: VetCareStore) { self.store = store }
    @State private var productName = ""
    @State private var sku = ""
    @State private var unit = ""
    @State private var buyText = ""
    @State private var sellText = ""
    @State private var receiveIndex = 0
    @State private var sellIndex = 0
    @State private var supplierName = ""
    @State private var invoiceNumber = ""
    @State private var batchNumber = ""
    @State private var expiry = ""
    @State private var receiveQty = ""
    @State private var unitCostText = ""
    @State private var sellKindIndex = 0
    @State private var sellQty = ""
    @State private var adjIndex = 0
    @State private var adjDelta = ""
    @State private var adjReason = ""
    @State private var posIndex = 0
    @State private var posQty = ""
    @State private var posDiscount = ""
    @State private var payMethodIndex = 0
    @State private var cart: [[String: Any]] = []
    @State private var receiptSale: [String: Any]?

    private var products: [[String: Any]] { records(store.pharmacy, "products") }

    // Reports + compliance derivations (web/Android parity), recomputed
    // from the pharmacy document like `stockOf` below.
    private var salesTodayCount: Int {
        records(store.pharmacy, "sales").filter {
            clinicDayOf(stringField($0, "createdAt")) == clinicToday() && stringField($0, "status") != "voided"
        }.count
    }

    private var salesTodayMinor: Int {
        records(store.pharmacy, "sales")
            .filter { clinicDayOf(stringField($0, "createdAt")) == clinicToday() && stringField($0, "status") != "voided" }
            .reduce(0) { $0 + intField($1, "totalMinor") }
    }

    private var salesTotalMinor: Int {
        records(store.pharmacy, "sales").reduce(0) { $0 + intField($1, "totalMinor") }
    }

    private var purchasesTotalMinor: Int {
        records(store.pharmacy, "purchases").reduce(0) { $0 + intField($1, "totalMinor") }
    }

    private var stockValueMinor: Int {
        records(store.pharmacy, "batches").reduce(0) { partial, batch in
            if case .success(let quantity) = store.engine.batchQuantity(pharmacy: store.pharmacy, batchId: stringField(batch, "id")) {
                return partial + Int(quantity * Double(intField(batch, "unitCostMinor")))
            }
            return partial
        }
    }

    private var expiredBatches: [String] { complianceBatches().expired }

    private var expiringSoon: [String] { complianceBatches().soon }

    private func complianceBatches() -> (expired: [String], soon: [String]) {
        let todayMonth = String(clinicToday().prefix(7))
        let horizon = clinicMonth(offsetMonths: 3)
        var expired: [String] = []
        var soon: [String] = []
        for batch in records(store.pharmacy, "batches") {
            let expiryDate = stringField(batch, "expiryDate")
            if expiryDate.count < 7 { continue }
            let expiryMonth = String(expiryDate.prefix(7))
            let productName = products.first { stringField($0, "id") == stringField(batch, "productId") }.map { stringField($0, "name") } ?? ""
            let label = "\(productName) · batch \(stringField(batch, "batchNumber")) · expires \(expiryDate)"
            if expiryMonth < todayMonth {
                expired.append(label)
            } else if expiryMonth <= horizon {
                soon.append(label)
            }
        }
        return (expired, soon)
    }

    private var lowStockNames: [String] {
        products
            .filter { stockOf(stringField($0, "id")) <= Double(intField($0, "minimumStock")) }
            .map { stringField($0, "name") }
    }

    private var cartSubtotal: Int {
        cart.reduce(0) { $0 + Int((doubleField($1, "quantity") * Double(intField($1, "unitPriceMinor"))).rounded()) }
    }

    private var cartDiscount: Int {
        if posDiscount.trimmingCharacters(in: .whitespaces).isEmpty { return 0 }
        switch bahtToMinor(posDiscount) {
        case .success(let value): return value
        case .failure: return 0
        }
    }

    private func stockOf(_ productId: String) -> Double {
        records(store.pharmacy, "batches")
            .filter { stringField($0, "productId") == productId }
            .reduce(0) { partial, batch in
                // Display only: a failed quantity call shows 0 here; the
                // adjust/dispense paths surface the error instead.
                switch store.engine.batchQuantity(pharmacy: store.pharmacy, batchId: stringField(batch, "id")) {
                case .success(let quantity): return partial + quantity
                case .failure: return partial
                }
            }
    }

    public var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                let sales = records(store.pharmacy, "sales")
                Text("Pharmacy").font(.custom(VetCareFont.bold, size: 22, relativeTo: .title2))
                ForEach(products, id: \.idHash) { product in
                    let stock = stockOf(stringField(product, "id"))
                    let minimum = (product["minimumStock"] as? NSNumber)?.intValue ?? 0
                    Text("\(stringField(product, "name")) · SKU \(stringField(product, "sku")) · stock \(stock) \(stringField(product, "unit"))\(stock <= Double(minimum) ? " · low stock" : "")").vetCardRow()
                }
                SectionCard("Add product") {
                TextField("Product name", text: $productName)
                TextField("SKU", text: $sku)
                TextField("Unit (bottle, tablet, …)", text: $unit)
                TextField("Purchase price (THB)", text: $buyText)
                TextField("Selling price (THB)", text: $sellText)
                Button("Add product", action: addProduct).buttonStyle(.borderedProminent)
                }
                SectionCard("Receive stock") {
                productPicker(title: "Product", selection: $receiveIndex)
                TextField("Supplier name", text: $supplierName)
                TextField("Invoice number", text: $invoiceNumber)
                TextField("Batch / lot number", text: $batchNumber)
                TextField("Expiry (YYYY-MM)", text: $expiry)
                TextField("Quantity", text: $receiveQty)
                TextField("Unit cost (THB)", text: $unitCostText)
                Button("Receive stock", action: receiveStock).buttonStyle(.borderedProminent)
                }
                SectionCard("Sell / dispense") {
                productPicker(title: "Product", selection: $sellIndex)
                Picker("Kind", selection: $sellKindIndex) {
                    Text("Retail sale").tag(0)
                    Text("Clinical dispensing").tag(1)
                }
                .pickerStyle(.segmented)
                TextField("Quantity", text: $sellQty)
                Button("Sell / dispense", action: sellStock).buttonStyle(.borderedProminent)
                }
                SectionCard("POS — cart") {
                if !products.isEmpty {
                    productPicker(title: "Product", selection: $posIndex)
                }
                TextField("Quantity", text: $posQty)
                Button("Add to cart", action: addToCart).buttonStyle(.bordered)
                ForEach(cart.indices, id: \.self) { index in
                    HStack {
                        Text("\(stringField(cart[index], "name")) ×\(doubleField(cart[index], "quantity")) — \(formatBaht(Int((doubleField(cart[index], "quantity") * Double(intField(cart[index], "unitPriceMinor"))).rounded())))")
                        Spacer()
                        Button("Remove") { cart.remove(at: index) }
                    }
                }
                Text("Subtotal \(formatBaht(cartSubtotal)) · Discount \(formatBaht(cartDiscount)) · Total \(formatBaht(cartSubtotal - cartDiscount))")
                TextField("Discount (THB, optional)", text: $posDiscount)
                Picker("Payment method", selection: $payMethodIndex) {
                    Text("Cash").tag(0)
                    Text("Bank transfer").tag(1)
                    Text("QR").tag(2)
                    Text("Card").tag(3)
                    Text("Other").tag(4)
                }
                Button("Charge sale", action: chargeSale).buttonStyle(.borderedProminent)
                }
                SectionCard("Sales history") {
                if sales.isEmpty {
                    Text("No sales yet.")
                }
                ForEach(sales, id: \.idHash) { sale in
                    HStack {
                        Text("\(stringField(sale, "number")) · \(String(stringField(sale, "createdAt").prefix(16))) · \(formatBaht(intField(sale, "totalMinor"))) · \(stringField(sale, "status"))")
                        Spacer()
                        Button("Receipt") { receiptSale = sale }.buttonStyle(.bordered)
                    }
                    .onTapGesture { receiptSale = sale }
                }
                }
                SectionCard("Reports") {
                Text("Sales today: \(salesTodayCount) (\(formatBaht(salesTodayMinor)))")
                Text("Sales total: \(formatBaht(salesTotalMinor))")
                Text("Purchases total: \(formatBaht(purchasesTotalMinor))")
                Text("Stock value at cost: \(formatBaht(stockValueMinor))")
                }
                SectionCard("Compliance — expiring & low stock") {
                if expiredBatches.isEmpty && expiringSoon.isEmpty && lowStockNames.isEmpty {
                    Text("Nothing flagged.")
                }
                ForEach(expiredBatches, id: \.self) { line in Text("Expired: \(line)") }
                ForEach(expiringSoon, id: \.self) { line in Text("Expiring within 90 days: \(line)") }
                ForEach(lowStockNames, id: \.self) { name in Text("Low stock: \(name)") }
                }
                SectionCard("Adjust stock") {
                let batches = records(store.pharmacy, "batches")
                if !batches.isEmpty {
                    Picker("Batch", selection: $adjIndex) {
                        ForEach(batches.indices, id: \.self) { index in
                            let batch = batches[index]
                            let productName = products.first { stringField($0, "id") == stringField(batch, "productId") }.map { stringField($0, "name") } ?? ""
                            Text("\(productName) · batch \(stringField(batch, "batchNumber"))").tag(index)
                        }
                    }
                    TextField("Quantity delta (e.g. -2 or 5)", text: $adjDelta)
                    TextField("Reason", text: $adjReason)
                    Button("Adjust stock", action: adjustStock).buttonStyle(.borderedProminent)
                }
                }
            }
            .padding()
        }
        .sheet(isPresented: Binding(get: { receiptSale != nil }, set: { if !$0 { receiptSale = nil } })) {
            if let sale = receiptSale {
                receiptView(sale)
            }
        }
    }

    private func productPicker(title: String, selection: Binding<Int>) -> some View {
        Picker(title, selection: selection) {
            ForEach(products.indices, id: \.self) { index in
                Text(stringField(products[index], "name")).tag(index)
            }
        }
    }

    private func addProduct() {
        let buy: Int
        let sell: Int
        switch (bahtToMinor(buyText), bahtToMinor(sellText)) {
        case (.success(let b), .success(let s)): buy = b; sell = s
        case (.failure(let error), _), (_, .failure(let error)):
            store.status = "⚠ \(error.localizedDescription)"
            return
        }
        let action: [String: Any] = [
            "type": "product.create",
            "product": [
                "name": productName, "sku": sku, "unit": unit,
                "purchasePriceMinor": buy, "sellingPriceMinor": sell,
            ],
        ]
        applyPharmacy(action, successMessage: "Product added.")
    }

    private func applyPharmacy(_ action: [String: Any], successMessage: String) {
        switch store.engine.applyPharmacyAction(action) {
        case .success(let value):
            if let document = value["document"] as? [String: Any] {
                store.pharmacy = document
                store.reload()
            }
            store.status = successMessage
        case .failure(let error):
            store.status = "⚠ \(error.localizedDescription)"
        }
    }

    private func receiveStock() {
        guard products.indices.contains(receiveIndex) else {
            store.status = "⚠ Add a product first."
            return
        }
        let product = products[receiveIndex]
        guard !invoiceNumber.trimmingCharacters(in: .whitespaces).isEmpty else {
            store.status = "⚠ Invoice number is required."
            return
        }
        if ((product["trackBatches"] as? Bool) ?? true) && batchNumber.trimmingCharacters(in: .whitespaces).isEmpty {
            store.status = "⚠ Batch / lot number is required."
            return
        }
        if ((product["trackExpiry"] as? Bool) ?? true) && expiry.trimmingCharacters(in: .whitespaces).isEmpty {
            store.status = "⚠ Expiry (YYYY-MM) is required."
            return
        }
        guard let quantity = Double(receiveQty), quantity > 0 else {
            store.status = "⚠ Quantity must be a positive number."
            return
        }
        let unitCost: Int
        switch bahtToMinor(unitCostText) {
        case .success(let value): unitCost = value
        case .failure(let error):
            store.status = "⚠ \(error.localizedDescription)"
            return
        }
        var line: [String: Any] = [
            "productId": stringField(product, "id"),
            "batchNumber": batchNumber,
            "quantity": quantity,
            "unitCostMinor": unitCost,
        ]
        if !expiry.isEmpty { line["expiryDate"] = expiry }
        let action: [String: Any] = [
            "type": "purchase.receive",
            "supplierName": supplierName,
            "invoiceNumber": invoiceNumber.trimmingCharacters(in: .whitespaces),
            "lines": [line],
        ]
        applyPharmacy(action, successMessage: "Stock received (FEFO batch created).")
    }

    private func adjustStock() {
        let batches = records(store.pharmacy, "batches")
        guard batches.indices.contains(adjIndex) else {
            store.status = "⚠ Receive stock into a batch first."
            return
        }
        let batch = batches[adjIndex]
        guard let delta = Double(adjDelta) else {
            store.status = "⚠ Delta must be a number."
            return
        }
        let action: [String: Any] = [
            "type": "stock.adjust",
            "batchId": stringField(batch, "id"),
            "delta": delta,
            "reason": adjReason,
        ]
        applyPharmacy(action, successMessage: "Stock adjusted.")
    }

    private func addToCart() {
        guard products.indices.contains(posIndex) else {
            store.status = "⚠ Add a product first."
            return
        }
        guard let quantity = Double(posQty), quantity > 0 else {
            store.status = "⚠ Quantity must be a positive number."
            return
        }
        let product = products[posIndex]
        let productId = stringField(product, "id")
        if let index = cart.firstIndex(where: { stringField($0, "productId") == productId }) {
            var line = cart[index]
            line["quantity"] = doubleField(line, "quantity") + quantity
            cart[index] = line
        } else {
            cart.append([
                "productId": productId,
                "name": stringField(product, "name"),
                "quantity": quantity,
                "unitPriceMinor": intField(product, "sellingPriceMinor"),
            ])
        }
    }

    private func chargeSale() {
        guard !cart.isEmpty else {
            store.status = "⚠ Add at least one item to the cart."
            return
        }
        let discount: Int
        if posDiscount.trimmingCharacters(in: .whitespaces).isEmpty {
            discount = 0
        } else {
            switch bahtToMinor(posDiscount) {
            case .success(let value): discount = value
            case .failure(let error):
                store.status = "⚠ \(error.localizedDescription)"
                return
            }
        }
        let subtotal = cart.reduce(0) { $0 + Int((doubleField($1, "quantity") * Double(intField($1, "unitPriceMinor"))).rounded()) }
        guard discount <= subtotal else {
            store.status = "⚠ Discount cannot exceed the subtotal."
            return
        }
        let lines: [[String: Any]] = cart.map {
            [
                "productId": stringField($0, "productId"),
                "quantity": doubleField($0, "quantity"),
                "unitPriceMinor": intField($0, "unitPriceMinor"),
            ]
        }
        let methods = ["cash", "bank_transfer", "qr", "card", "other"]
        let action: [String: Any] = [
            "type": "sale.create",
            "kind": "retail",
            "lines": lines,
            "discountMinor": discount,
            "payment": [
                "method": methods.indices.contains(payMethodIndex) ? methods[payMethodIndex] : "cash",
                "amountMinor": subtotal - discount,
            ],
        ]
        switch store.engine.applyPharmacyAction(action) {
        case .success(let value):
            if let document = value["document"] as? [String: Any] {
                store.pharmacy = document
                store.reload()
            }
            let number = (value["result"] as? [String: Any])?["number"] as? String ?? ""
            store.status = "Sale \(number) recorded."
            cart = []
            posDiscount = ""
            posQty = ""
        case .failure(let error):
            store.status = "⚠ \(error.localizedDescription)"
        }
    }

    private func receiptText(_ sale: [String: Any]) -> String {
        var lines: [String] = []
        lines.append(stringField(sale, "number"))
        lines.append(String(stringField(sale, "createdAt").prefix(16)))
        for line in (sale["lines"] as? [[String: Any]] ?? []) {
            let quantity = doubleField(line, "quantity")
            let unitPrice = intField(line, "unitPriceMinor")
            lines.append("\(stringField(line, "description")) ×\(quantity) @ \(formatBaht(unitPrice)) = \(formatBaht(Int((quantity * Double(unitPrice)).rounded())))")
        }
        lines.append("Discount \(formatBaht(intField(sale, "discountMinor")))")
        lines.append("Total \(formatBaht(intField(sale, "totalMinor")))")
        for payment in (sale["payments"] as? [[String: Any]] ?? []) {
            lines.append("\(stringField(payment, "method")) \(formatBaht(intField(payment, "amountMinor")))")
        }
        lines.append("Status \(stringField(sale, "status"))")
        return lines.joined(separator: "\n")
    }

    private func receiptView(_ sale: [String: Any]) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Receipt").font(.custom(VetCareFont.bold, size: 20, relativeTo: .headline))
            ScrollView {
                Text(receiptText(sale))
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .textSelection(.enabled)
            }
            Button("Close") { receiptSale = nil }.buttonStyle(.bordered)
        }
        .padding()
        .frame(minWidth: 380, minHeight: 340)
    }

    private func sellStock() {
        guard products.indices.contains(sellIndex) else {
            store.status = "⚠ Add a product first."
            return
        }
        let product = products[sellIndex]
        guard let quantity = Double(sellQty), quantity > 0 else {
            store.status = "⚠ Quantity must be a positive number."
            return
        }
        let action: [String: Any] = [
            "type": "sale.dispense",
            "productId": stringField(product, "id"),
            "quantity": quantity,
            "kind": sellKindIndex == 0 ? "sale" : "dispensing",
        ]
        applyPharmacy(action, successMessage: "Stock moved (FEFO batches consumed).")
    }
}


