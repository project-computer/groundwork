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

    private var products: [[String: Any]] { records(store.pharmacy, "products") }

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


