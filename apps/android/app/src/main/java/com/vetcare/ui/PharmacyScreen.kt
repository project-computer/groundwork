package com.vetcare.ui
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.border
import androidx.compose.foundation.background

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import android.graphics.BitmapFactory
import android.net.Uri
import android.provider.OpenableColumns
import android.util.Base64
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.clickable
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.vetcare.R
import com.vetcare.core.Engine
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.time.Instant
import java.time.LocalDateTime
import java.time.OffsetDateTime
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import java.util.Calendar
import java.util.UUID
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import androidx.compose.runtime.rememberCoroutineScope

@Composable
fun PharmacyScreen(
    engine: Engine,
    doc: JSONObject,
    onSave: (JSONObject) -> Unit,
    onStatus: (String) -> Unit,
) {
    var productName by remember { mutableStateOf("") }
    var sku by remember { mutableStateOf("") }
    var unit by remember { mutableStateOf("") }
    var buyText by remember { mutableStateOf("") }
    var sellText by remember { mutableStateOf("") }

    val products = arrayOf(doc, "products")
    val productNames = (0 until products.length()).map { products.getJSONObject(it).optString("name") }
    var receiveIndex by remember { mutableStateOf(0) }
    var sellIndex by remember { mutableStateOf(0) }
    var supplierName by remember { mutableStateOf("") }
    var invoiceNumber by remember { mutableStateOf("") }
    var batchNumber by remember { mutableStateOf("") }
    var expiry by remember { mutableStateOf("") }
    var receiveQty by remember { mutableStateOf("") }
    var unitCostText by remember { mutableStateOf("") }
    var sellKindIndex by remember { mutableStateOf(0) }
    var sellQty by remember { mutableStateOf("") }
    var posIndex by remember { mutableStateOf(0) }
    var posQty by remember { mutableStateOf("") }
    var posDiscount by remember { mutableStateOf("") }
    var payMethodIndex by remember { mutableStateOf(0) }
    val cart = remember { mutableStateListOf<JSONObject>() }
    var receiptSale by remember { mutableStateOf<JSONObject?>(null) }
    var adjIndex by remember { mutableStateOf(0) }
    var adjDelta by remember { mutableStateOf("") }
    var adjReason by remember { mutableStateOf("") }
    var receiveSupplierIndex by remember { mutableStateOf(0) }
    var reportPeriodIndex by remember { mutableStateOf(2) }
    var supplierEditId by remember { mutableStateOf<String?>(null) }
    var supName by remember { mutableStateOf("") }
    var supPhone by remember { mutableStateOf("") }
    var supEmail by remember { mutableStateOf("") }
    var supAddress by remember { mutableStateOf("") }
    val pharmacyRecord = doc.optJSONObject("pharmacy") ?: JSONObject()
    val licenseRecord = pharmacyRecord.optJSONObject("license") ?: JSONObject()
    var licNumber by remember { mutableStateOf(licenseRecord.optString("licenseNumber")) }
    var licType by remember { mutableStateOf(licenseRecord.optString("licenseType", "ข.ย.3")) }
    var licPractitioner by remember { mutableStateOf(licenseRecord.optString("responsiblePractitioner")) }
    var licPremises by remember {
        mutableStateOf(licenseRecord.optString("premisesAddress").ifEmpty { pharmacyRecord.optString("address") })
    }
    var licValidFrom by remember { mutableStateOf(licenseRecord.optString("validFrom")) }
    var licValidUntil by remember { mutableStateOf(licenseRecord.optString("validUntil")) }
    var licConditions by remember { mutableStateOf(licenseRecord.optString("conditions")) }
    val context = LocalContext.current

    fun stockOf(productId: String): Double {
        val batches = arrayOf(doc, "batches")
        var total = 0.0
        for (i in 0 until batches.length()) {
            val batch = batches.getJSONObject(i)
            if (batch.optString("productId") == productId) {
                total += engine.batchQuantity(doc, batch.optString("id")).getOrElse { 0.0 } // display only
            }
        }
        return total
    }

    val batches = arrayOf(doc, "batches")
    fun formatBaht(minor: Int): String =
        "THB " + String.format(java.util.Locale.US, "%,.2f", minor / 100.0)

    fun formatBaht(minor: Long): String = formatBaht(minor.toInt())

    // Clinic-day bucketing (+07:00 convention, web parity).
    fun clinicDayOf(iso: String): String = try {
        OffsetDateTime.parse(iso).withOffsetSameInstant(ZoneOffset.ofHours(7)).toLocalDate().toString()
    } catch (e: Exception) {
        iso.take(10)
    }

    val salesArray = arrayOf(doc, "sales")
    val purchasesArray = arrayOf(doc, "purchases")
    val refundsArray = arrayOf(doc, "refunds")
    val dispensingsArray = arrayOf(doc, "dispensings")
    val stockMovementsArray = arrayOf(doc, "stockMovements")
    val suppliersArray = arrayOf(doc, "suppliers")
    val supplierNames = (0 until suppliersArray.length()).map { suppliersArray.getJSONObject(it).optString("name") }
    val clinicToday = java.time.LocalDate.now(ZoneOffset.ofHours(7))
    val todayMonth = clinicToday.toString().substring(0, 7)
    val expiringHorizon = java.time.YearMonth.from(clinicToday).plusMonths(3).toString()
    var salesTodayCount = 0
    var salesTodayMinor = 0
    var salesTotalMinor = 0
    for (i in 0 until salesArray.length()) {
        val sale = salesArray.getJSONObject(i)
        val total = sale.optInt("totalMinor", 0)
        salesTotalMinor += total
        if (clinicDayOf(sale.optString("createdAt")) == clinicToday.toString() && sale.optString("status") != "voided") {
            salesTodayCount += 1
            salesTodayMinor += total
        }
    }
    var purchasesTotalMinor = 0
    for (i in 0 until purchasesArray.length()) {
        purchasesTotalMinor += purchasesArray.getJSONObject(i).optInt("totalMinor", 0)
    }
    var stockValueMinor = 0L
    var batchesWithStock = 0
    val allBatchesArray = arrayOf(doc, "batches")
    for (i in 0 until allBatchesArray.length()) {
        val batch = allBatchesArray.getJSONObject(i)
        val qty = engine.batchQuantity(doc, batch.optString("id")).getOrElse { 0.0 }
        if (qty > 0) batchesWithStock += 1
        stockValueMinor += (qty * batch.optInt("unitCostMinor", 0)).toLong()
    }
    val expiringSoon = mutableListOf<String>()
    val expiredBatches = mutableListOf<String>()
    for (i in 0 until allBatchesArray.length()) {
        val batch = allBatchesArray.getJSONObject(i)
        val expiryDate = batch.optString("expiryDate")
        if (expiryDate.length < 7) continue
        val expiryMonth = expiryDate.substring(0, 7)
        var productNameForExpiry = ""
        for (j in 0 until products.length()) {
            val candidate = products.getJSONObject(j)
            if (candidate.optString("id") == batch.optString("productId")) productNameForExpiry = candidate.optString("name")
        }
        val label = "$productNameForExpiry · batch ${batch.optString("batchNumber")} · expires $expiryDate"
        if (expiryMonth < todayMonth) expiredBatches.add(label)
        else if (expiryMonth <= expiringHorizon) expiringSoon.add(label)
    }
    val lowStockNames = (0 until products.length()).map { products.getJSONObject(it) }
        .filter { stockOf(it.optString("id")) <= it.optInt("minimumStock", 0) }
        .map { it.optString("name") }

    val batchIds = mutableListOf<String>()
    val batchLabels = mutableListOf<String>()
    for (i in 0 until batches.length()) {
        val batch = batches.getJSONObject(i)
        val batchId = batch.optString("id")
        batchIds.add(batchId)
        var productNameForBatch = ""
        for (j in 0 until products.length()) {
            val candidate = products.getJSONObject(j)
            if (candidate.optString("id") == batch.optString("productId")) {
                productNameForBatch = candidate.optString("name")
            }
        }
        batchLabels.add("$productNameForBatch · batch ${batch.optString("batchNumber")} · ${formatQuantity(engine.batchQuantity(doc, batchId).getOrElse { 0.0 })}")
    }
    Column(
        modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Text(stringResource(R.string.nav_pharmacy), style = MaterialTheme.typography.headlineSmall)
        for (i in 0 until products.length()) {
            val product = products.getJSONObject(i)
            val stock = stockOf(product.optString("id"))
            val lowStock = stock <= product.optInt("minimumStock", 0)
            val lowStockSuffix = if (lowStock) " · ${stringResource(R.string.low_stock)}" else ""
            Text(
                "${product.optString("name")} · SKU ${product.optString("sku")} · stock ${formatQuantity(stock)} ${product.optString("unit")}" +
                    lowStockSuffix,
                modifier = Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surface, MaterialTheme.shapes.medium).border(BorderStroke(1.dp, MaterialTheme.colorScheme.outline), MaterialTheme.shapes.medium).padding(12.dp),
            )
        }
        SectionCard(stringResource(R.string.add_product)) {
        Field(productName, { productName = it }, stringResource(R.string.product_name))
        Field(sku, { sku = it }, stringResource(R.string.sku))
        Field(unit, { unit = it }, stringResource(R.string.unit))
        Field(buyText, { buyText = it }, stringResource(R.string.purchase_price_thb))
        Field(sellText, { sellText = it }, stringResource(R.string.selling_price_thb))
        PrimaryButton(onClick = {
            val buy = bahtToMinor(buyText).getOrElse {
                onStatus("⚠ ${it.message}")
                return@PrimaryButton
            }
            val sell = bahtToMinor(sellText).getOrElse {
                onStatus("⚠ ${it.message}")
                return@PrimaryButton
            }
            val action = JSONObject()
                .put("type", "product.create")
                .put(
                    "product",
                    JSONObject()
                        .put("name", productName.trim())
                        .put("sku", sku.trim())
                        .put("unit", unit.trim())
                        .put("purchasePriceMinor", buy)
                        .put("sellingPriceMinor", sell),
                )
            engine.applyPharmacyAction(action).fold(
                onSuccess = { value ->
                    value.optJSONObject("document")?.let { onSave(it) }
                    onStatus("Product added.")
                },
                onFailure = { onStatus("⚠ ${it.message}") },
            )
        }) {
            Text(stringResource(R.string.add_product))
        }

        }
        SectionCard(stringResource(R.string.receive_stock)) {
        if (productNames.isNotEmpty()) {
            Selector(productNames, receiveIndex, { receiveIndex = it }, stringResource(R.string.product_name))
        }
        if (supplierNames.isNotEmpty()) {
            Selector(supplierNames, receiveSupplierIndex, { receiveSupplierIndex = it }, stringResource(R.string.supplier_name))
        }
        Field(supplierName, { supplierName = it }, stringResource(R.string.supplier_name))
        Field(invoiceNumber, { invoiceNumber = it }, stringResource(R.string.invoice_number))
        Field(batchNumber, { batchNumber = it }, stringResource(R.string.batch_lot_number))
        Field(expiry, { expiry = it }, stringResource(R.string.expiry_yyyy_mm))
        Field(receiveQty, { receiveQty = it }, stringResource(R.string.quantity))
        Field(unitCostText, { unitCostText = it }, stringResource(R.string.unit_cost_thb))
        PrimaryButton(onClick = {
            val product = products.optJSONObject(receiveIndex)
            if (product == null) {
                onStatus("⚠ Add a product first.")
                return@PrimaryButton
            }
            if (supplierName.isBlank() && suppliersArray.length() == 0) {
                onStatus("⚠ Add a supplier first (Suppliers section below), or type a supplier name.")
                return@PrimaryButton
            }
            if (invoiceNumber.isBlank()) {
                onStatus("⚠ Invoice number is required.")
                return@PrimaryButton
            }
            if (product.optBoolean("trackBatches", true) && batchNumber.isBlank()) {
                onStatus("⚠ Batch / lot number is required.")
                return@PrimaryButton
            }
            if (product.optBoolean("trackExpiry", true) && expiry.isBlank()) {
                onStatus("⚠ Expiry (YYYY-MM) is required.")
                return@PrimaryButton
            }
            val quantity = receiveQty.trim().toDoubleOrNull()?.takeIf { it > 0.0 }
            if (quantity == null) {
                onStatus("⚠ Quantity must be a positive number.")
                return@PrimaryButton
            }
            val unitCost = bahtToMinor(unitCostText).getOrElse {
                onStatus("⚠ ${it.message}")
                return@PrimaryButton
            }
            val line = JSONObject()
                .put("productId", product.optString("id"))
                .put("batchNumber", batchNumber.trim())
                .put("quantity", quantity)
                .put("unitCostMinor", unitCost)
            if (expiry.isNotBlank()) line.put("expiryDate", expiry.trim())
            val action = JSONObject()
                .put("type", "purchase.receive")
                .put("invoiceNumber", invoiceNumber.trim())
                .put("lines", org.json.JSONArray().put(line))
            if (supplierName.isNotBlank()) {
                action.put("supplierName", supplierName.trim())
            } else {
                val supplier = suppliersArray.optJSONObject(receiveSupplierIndex)
                if (supplier != null) action.put("supplierId", supplier.optString("id"))
            }
            engine.applyPharmacyAction(action).fold(
                onSuccess = { value ->
                    value.optJSONObject("document")?.let { onSave(it) }
                    onStatus("Stock received (FEFO batch created).")
                },
                onFailure = { onStatus("⚠ ${it.message}") },
            )
        }) {
            Text(stringResource(R.string.receive_stock))
        }

        }
        SectionCard(stringResource(R.string.suppliers)) {
        Text(stringResource(R.string.supplier_hint))
        for (i in 0 until suppliersArray.length()) {
            val supplier = suppliersArray.getJSONObject(i)
            val purchaseCount = (0 until purchasesArray.length()).count {
                purchasesArray.getJSONObject(it).optString("supplierId") == supplier.optString("id")
            }
            Row(verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
                Column(modifier = Modifier.weight(1f)) {
                    Text(supplier.optString("name"), fontWeight = FontWeight.Bold)
                    val contact = listOf(
                        supplier.optString("phone"),
                        supplier.optString("email"),
                        supplier.optString("address"),
                    ).filter { it.isNotEmpty() }.joinToString(" · ")
                    if (contact.isNotEmpty()) Text(contact)
                    Text("${stringResource(R.string.supplier_invoices_received)}: $purchaseCount")
                }
                TextButton(onClick = {
                    supplierEditId = supplier.optString("id")
                    supName = supplier.optString("name")
                    supPhone = supplier.optString("phone")
                    supEmail = supplier.optString("email")
                    supAddress = supplier.optString("address")
                }) { Text(stringResource(R.string.edit)) }
            }
        }
        Field(supName, { supName = it }, stringResource(R.string.supplier_name))
        Field(supPhone, { supPhone = it }, stringResource(R.string.phone))
        Field(supEmail, { supEmail = it }, stringResource(R.string.email))
        Field(supAddress, { supAddress = it }, stringResource(R.string.address))
        PrimaryButton(onClick = {
            if (supName.isBlank()) {
                onStatus("⚠ Give the supplier a name.")
                return@PrimaryButton
            }
            val supplierJson = JSONObject()
                .put("name", supName.trim())
                .put("phone", supPhone.trim())
                .put("email", supEmail.trim())
                .put("address", supAddress.trim())
            supplierEditId?.let { supplierJson.put("id", it) }
            val action = JSONObject()
                .put("type", "supplier.upsert")
                .put("supplier", supplierJson)
            engine.applyPharmacyAction(action).fold(
                onSuccess = { value ->
                    value.optJSONObject("document")?.let { onSave(it) }
                    onStatus("Supplier saved.")
                    supplierEditId = null
                    supName = ""; supPhone = ""; supEmail = ""; supAddress = ""
                },
                onFailure = { onStatus("⚠ ${it.message}") },
            )
        }) {
            Text(stringResource(R.string.add_supplier))
        }
        if (supplierEditId != null) {
            TextButton(onClick = {
                supplierEditId = null
                supName = ""; supPhone = ""; supEmail = ""; supAddress = ""
            }) { Text(stringResource(R.string.cancel)) }
        }
        }
        SectionCard(stringResource(R.string.sell_dispense)) {
        if (productNames.isNotEmpty()) {
            Selector(productNames, sellIndex, { sellIndex = it }, stringResource(R.string.product_name))
        }
        Selector(
            listOf(stringResource(R.string.retail_sale), stringResource(R.string.clinical_dispensing)),
            sellKindIndex, { sellKindIndex = it }, stringResource(R.string.kind),
        )
        Field(sellQty, { sellQty = it }, stringResource(R.string.quantity))
        PrimaryButton(onClick = {
            val product = products.optJSONObject(sellIndex)
            if (product == null) {
                onStatus("⚠ Add a product first.")
                return@PrimaryButton
            }
            val quantity = sellQty.trim().toDoubleOrNull()?.takeIf { it > 0.0 }
            if (quantity == null) {
                onStatus("⚠ Quantity must be a positive number.")
                return@PrimaryButton
            }
            val action = JSONObject()
                .put("type", "sale.dispense")
                .put("productId", product.optString("id"))
                .put("quantity", quantity)
                .put("kind", if (sellKindIndex == 0) "sale" else "dispensing")
            engine.applyPharmacyAction(action).fold(
                onSuccess = { value ->
                    value.optJSONObject("document")?.let { onSave(it) }
                    onStatus("Stock moved (FEFO batches consumed).")
                },
                onFailure = { onStatus("⚠ ${it.message}") },
            )
        }) {
            Text(stringResource(R.string.sell_dispense))
        }
        }
        SectionCard(stringResource(R.string.pos_cart)) {
        if (productNames.isNotEmpty()) {
            Selector(productNames, posIndex, { posIndex = it }, stringResource(R.string.product_name))
        }
        Field(posQty, { posQty = it }, stringResource(R.string.quantity))
        Button(
            onClick = {
                val product = products.optJSONObject(posIndex)
                if (product == null) {
                    onStatus("⚠ Add a product first.")
                    return@Button
                }
                val quantity = posQty.trim().toDoubleOrNull()?.takeIf { it > 0.0 }
                if (quantity == null) {
                    onStatus("⚠ Quantity must be a positive number.")
                    return@Button
                }
                val existing = cart.firstOrNull { it.optString("productId") == product.optString("id") }
                if (existing != null) {
                    existing.put("quantity", existing.optDouble("quantity") + quantity)
                } else {
                    cart.add(
                        JSONObject()
                            .put("productId", product.optString("id"))
                            .put("name", product.optString("name"))
                            .put("quantity", quantity)
                            .put("unitPriceMinor", product.optInt("sellingPriceMinor", 0)),
                    )
                }
            },
            shape = MaterialTheme.shapes.small,
            colors = androidx.compose.material3.ButtonDefaults.buttonColors(
                containerColor = MaterialTheme.colorScheme.surface,
                contentColor = MaterialTheme.colorScheme.onSurface,
            ),
            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
        ) { Text(stringResource(R.string.add_to_cart)) }
        cart.forEachIndexed { index, line ->
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                Text("${line.optString("name")} ×${line.optDouble("quantity")} — ${formatBaht((line.optDouble("quantity") * line.optInt("unitPriceMinor")).toInt())}")
                TextButton(onClick = { cart.removeAt(index) }) { Text(stringResource(R.string.remove)) }
            }
        }
        val cartSubtotal = cart.sumOf { (it.optDouble("quantity") * it.optInt("unitPriceMinor")).toInt() }
        val cartDiscount = if (posDiscount.isBlank()) 0 else bahtToMinor(posDiscount).getOrElse { 0 }
        Text("Subtotal ${formatBaht(cartSubtotal)} · Discount ${formatBaht(cartDiscount)} · Total ${formatBaht(cartSubtotal - cartDiscount)}")
        Field(posDiscount, { posDiscount = it }, stringResource(R.string.discount_thb_optional))
        Selector(
            listOf(
                stringResource(R.string.cash), stringResource(R.string.bank_transfer),
                stringResource(R.string.qr), stringResource(R.string.card), stringResource(R.string.other),
            ),
            payMethodIndex, { payMethodIndex = it }, stringResource(R.string.payment_method),
        )
        PrimaryButton(onClick = {
            if (cart.isEmpty()) {
                onStatus("⚠ Add at least one item to the cart.")
                return@PrimaryButton
            }
            val discount = if (posDiscount.isBlank()) 0 else bahtToMinor(posDiscount).getOrElse {
                onStatus("⚠ ${it.message}")
                return@PrimaryButton
            }
            val subtotal = cart.sumOf { (it.optDouble("quantity") * it.optInt("unitPriceMinor")).toInt() }
            if (discount > subtotal) {
                onStatus("⚠ Discount cannot exceed the subtotal.")
                return@PrimaryButton
            }
            val lines = JSONArray()
            for (line in cart) {
                lines.put(
                    JSONObject()
                        .put("productId", line.optString("productId"))
                        .put("quantity", line.optDouble("quantity"))
                        .put("unitPriceMinor", line.optInt("unitPriceMinor", 0)),
                )
            }
            val methods = listOf("cash", "bank_transfer", "qr", "card", "other")
            val action = JSONObject()
                .put("type", "sale.create")
                .put("kind", "retail")
                .put("lines", lines)
                .put("discountMinor", discount)
                .put(
                    "payment",
                    JSONObject()
                        .put("method", methods.getOrElse(payMethodIndex) { "cash" })
                        .put("amountMinor", subtotal - discount),
                )
            engine.applyPharmacyAction(action).fold(
                onSuccess = { value ->
                    value.optJSONObject("document")?.let { onSave(it) }
                    onStatus("Sale ${value.optJSONObject("result")?.optString("number") ?: ""} recorded.")
                    cart.clear()
                    posDiscount = ""
                    posQty = ""
                },
                onFailure = { onStatus("⚠ ${it.message}") },
            )
        }) {
            Text(stringResource(R.string.charge_sale))
        }
        }
        SectionCard(stringResource(R.string.sales_history)) {
        if (salesArray.length() == 0) {
            Text(stringResource(R.string.no_sales_yet))
        }
        for (i in 0 until salesArray.length()) {
            val sale = salesArray.getJSONObject(i)
            Row(
                modifier = Modifier.fillMaxWidth().clickable { receiptSale = sale }.padding(vertical = 4.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Text("${sale.optString("number")} · ${sale.optString("createdAt").take(16)} · ${formatBaht(sale.optInt("totalMinor", 0))} · ${sale.optString("status")}")
                TextButton(onClick = { receiptSale = sale }) { Text(stringResource(R.string.receipt)) }
            }
        }
        }
        receiptSale?.let { sale ->
            val receiptText = buildString {
                append(sale.optString("number"))
                append("\n")
                append(sale.optString("createdAt").take(16))
                append("\n")
                val lines = sale.optJSONArray("lines") ?: JSONArray()
                for (i in 0 until lines.length()) {
                    val line = lines.optJSONObject(i)
                    append("\n${line.optString("description")} ×${line.optDouble("quantity")} @ ${formatBaht(line.optInt("unitPriceMinor", 0))} = ${formatBaht((line.optDouble("quantity") * line.optInt("unitPriceMinor")).toInt())}")
                }
                append("\nDiscount ${formatBaht(sale.optInt("discountMinor", 0))}")
                append("\nTotal ${formatBaht(sale.optInt("totalMinor", 0))}")
                val payments = sale.optJSONArray("payments") ?: JSONArray()
                for (i in 0 until payments.length()) {
                    val payment = payments.optJSONObject(i)
                    append("\n${payment.optString("method")} ${formatBaht(payment.optInt("amountMinor", 0))}")
                }
                append("\nStatus ${sale.optString("status")}")
            }
            Dialog(onDismissRequest = { receiptSale = null }) {
                Surface(shape = MaterialTheme.shapes.medium) {
                    Column(modifier = Modifier.padding(20.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        Text(stringResource(R.string.receipt), style = MaterialTheme.typography.headlineSmall)
                        Text(receiptText)
                        TextButton(onClick = { receiptSale = null }) { Text(stringResource(R.string.close)) }
                    }
                }
            }
        }
        SectionCard(stringResource(R.string.reports)) {
        val periodOptions = listOf(
            stringResource(R.string.today), stringResource(R.string.last_7_days),
            stringResource(R.string.last_30_days), stringResource(R.string.all_time),
        )
        Selector(periodOptions, reportPeriodIndex, { reportPeriodIndex = it }, stringResource(R.string.report_period))
        val periodStart: String? = when (reportPeriodIndex) {
            0 -> clinicToday.toString()
            1 -> clinicToday.minusDays(6).toString()
            2 -> clinicToday.minusDays(29).toString()
            else -> null
        }
        fun inPeriod(iso: String): Boolean = periodStart == null || clinicDayOf(iso) >= periodStart
        val paidSales = (0 until salesArray.length()).map { salesArray.getJSONObject(it) }
            .filter { it.optString("status") == "paid" && inPeriod(it.optString("createdAt")) }
        val revenueMinor = paidSales.sumOf { it.optInt("totalMinor", 0) }
        val refundsMinor = (0 until refundsArray.length()).map { refundsArray.getJSONObject(it) }
            .filter { inPeriod(it.optString("refundedAt")) }
            .sumOf { it.optInt("amountMinor", 0) }
        val purchasesMinor = (0 until purchasesArray.length()).map { purchasesArray.getJSONObject(it) }
            .filter { inPeriod(it.optString("receivedAt")) }
            .sumOf { it.optInt("totalMinor", 0) }
        val dispensingsCount = (0 until dispensingsArray.length()).count {
            inPeriod(dispensingsArray.getJSONObject(it).optString("dispensedAt"))
        }
        val soldByProduct = mutableMapOf<String, Triple<String, Double, Int>>()
        for (sale in paidSales) {
            val lines = sale.optJSONArray("lines") ?: JSONArray()
            for (i in 0 until lines.length()) {
                val line = lines.optJSONObject(i) ?: continue
                val productId = line.optString("productId")
                if (productId.isEmpty()) continue
                val name = line.optString("description").ifEmpty { productId }
                val qty = line.optDouble("quantity")
                val rev = (qty * line.optInt("unitPriceMinor", 0)).toInt()
                val existing = soldByProduct[productId]
                soldByProduct[productId] = if (existing == null) Triple(name, qty, rev)
                    else Triple(existing.first, existing.second + qty, existing.third + rev)
            }
        }
        val topProducts = soldByProduct.values.sortedByDescending { it.second }.take(6)
        val averageMinor = if (paidSales.isEmpty()) 0 else revenueMinor / paidSales.size
        Text("${stringResource(R.string.sales)}: ${formatBaht(revenueMinor)}")
        Text("${stringResource(R.string.bills_issued)}: ${paidSales.size}")
        Text("${stringResource(R.string.average_sale)}: ${formatBaht(averageMinor)}")
        Text("${stringResource(R.string.refunded)}: ${formatBaht(refundsMinor)}")
        Text("${stringResource(R.string.stock_value_at_cost)}: ${formatBaht(stockValueMinor.toInt())}")
        Text(stringResource(R.string.top_products), fontWeight = FontWeight.Bold)
        if (topProducts.isEmpty()) {
            Text(stringResource(R.string.no_sales_in_period))
        } else {
            for ((name, qty, rev) in topProducts) {
                Text("$name — ${formatQuantity(qty)} ${stringResource(R.string.sold)} · ${formatBaht(rev)}")
            }
        }
        Text("${stringResource(R.string.purchases_in_period)}: ${formatBaht(purchasesMinor)} · ${stringResource(R.string.dispensing_records)}: $dispensingsCount")
        Text("${stringResource(R.string.batches_with_stock)}: $batchesWithStock")
        Text("${stringResource(R.string.stock_movements_recorded)}: ${stockMovementsArray.length()}")
        Text("${stringResource(R.string.supplier_invoices_received)}: ${purchasesArray.length()}")
        Text("${stringResource(R.string.refunds_recorded)}: ${refundsArray.length()}")
        }
        SectionCard(stringResource(R.string.compliance)) {
        Text(stringResource(R.string.what_needs_attention), fontWeight = FontWeight.Bold)
        val unclassifiedCount = (0 until products.length()).count {
            products.getJSONObject(it).optString("regulatory") == "unclassified"
        }
        var expiredWithStock = 0
        for (i in 0 until allBatchesArray.length()) {
            val batch = allBatchesArray.getJSONObject(i)
            val expiryDate = batch.optString("expiryDate")
            if (expiryDate.length >= 7 && expiryDate.substring(0, 7) < todayMonth &&
                engine.batchQuantity(doc, batch.optString("id")).getOrElse { 0.0 } > 0
            ) expiredWithStock += 1
        }
        val gapLines = mutableListOf<String>()
        if (licNumber.isBlank()) gapLines.add(stringResource(R.string.license_number_missing))
        if (licPractitioner.isBlank()) gapLines.add(stringResource(R.string.no_practitioner_recorded))
        if (unclassifiedCount > 0) gapLines.add("$unclassifiedCount ${stringResource(R.string.unclassified_label)}")
        if (expiredWithStock > 0) gapLines.add("$expiredWithStock ${stringResource(R.string.expired_batches_label)}")
        if (gapLines.isEmpty()) {
            Text(stringResource(R.string.nothing_flagged))
        } else {
            for (gap in gapLines) Text("• $gap")
        }
        for (line in expiredBatches) Text("${stringResource(R.string.expired)}: $line")
        for (line in expiringSoon) Text("${stringResource(R.string.expiring_90d)}: $line")
        for (line in lowStockNames) Text("${stringResource(R.string.low_stock)}: $line")
        Text(stringResource(R.string.license_profile), fontWeight = FontWeight.Bold)
        Field(licNumber, { licNumber = it }, stringResource(R.string.license_number))
        Field(licType, { licType = it }, stringResource(R.string.license_type))
        Field(licPractitioner, { licPractitioner = it }, stringResource(R.string.responsible_practitioner))
        Field(licPremises, { licPremises = it }, stringResource(R.string.premises_address))
        Field(licValidFrom, { licValidFrom = it }, stringResource(R.string.valid_from))
        Field(licValidUntil, { licValidUntil = it }, stringResource(R.string.valid_until))
        Field(licConditions, { licConditions = it }, stringResource(R.string.conditions_notes))
        PrimaryButton(onClick = {
            val licenseJson = JSONObject()
                .put("licenseNumber", licNumber.trim())
                .put("licenseType", licType.trim())
                .put("responsiblePractitioner", licPractitioner.trim())
                .put("premisesAddress", licPremises.trim())
                .put("updatedAt", nowIso())
            if (licValidFrom.isNotBlank()) licenseJson.put("validFrom", licValidFrom.trim())
            if (licValidUntil.isNotBlank()) licenseJson.put("validUntil", licValidUntil.trim())
            if (licConditions.isNotBlank()) licenseJson.put("conditions", licConditions.trim())
            val action = JSONObject()
                .put("type", "pharmacy.update")
                .put("patch", JSONObject().put("license", licenseJson))
            engine.applyPharmacyAction(action).fold(
                onSuccess = { value ->
                    value.optJSONObject("document")?.let { onSave(it) }
                    onStatus("License profile saved.")
                },
                onFailure = { onStatus("⚠ ${it.message}") },
            )
        }) { Text(stringResource(R.string.save_license_profile)) }
        PrimaryButton(onClick = {
            try {
                val payload = JSONObject()
                    .put("format", "vetcare-compliance")
                    .put("version", 1)
                    .put("exportedAt", nowIso())
                    .put("clinic", JSONObject().put("id", pharmacyRecord.optString("id")).put("name", pharmacyRecord.optString("name")))
                    .put("license", licenseRecord)
                    .put("registers", JSONObject()
                        .put("products", arrayOf(doc, "products"))
                        .put("suppliers", suppliersArray)
                        .put("purchases", purchasesArray)
                        .put("batches", allBatchesArray)
                        .put("stockMovements", stockMovementsArray)
                        .put("dispensings", dispensingsArray)
                        .put("sales", salesArray)
                        .put("refunds", refundsArray))
                    .put("audit", arrayOf(doc, "audit"))
                val file = File(context.filesDir, "vetcare-compliance-$clinicToday.json")
                file.writeText(payload.toString(2))
                onStatus("Compliance records exported to ${file.absolutePath}.")
            } catch (error: Exception) {
                onStatus("⚠ ${error.message}")
            }
        }) { Text(stringResource(R.string.export_records)) }
        }
        SectionCard(stringResource(R.string.adjust_stock)) {
        if (batchLabels.isNotEmpty()) {
            Selector(batchLabels, adjIndex, { adjIndex = it }, stringResource(R.string.batch))
        }
        Field(adjDelta, { adjDelta = it }, stringResource(R.string.quantity_delta))
        Field(adjReason, { adjReason = it }, stringResource(R.string.reason))
        PrimaryButton(onClick = {
            val batchId = batchIds.getOrNull(adjIndex)
            if (batchId == null) {
                onStatus("⚠ Receive stock into a batch first.")
                return@PrimaryButton
            }
            val delta = adjDelta.trim().toDoubleOrNull()
            if (delta == null) {
                onStatus("⚠ Delta must be a number.")
                return@PrimaryButton
            }
            val action = JSONObject()
                .put("type", "stock.adjust")
                .put("batchId", batchId)
                .put("delta", delta)
                .put("reason", adjReason.trim())
            engine.applyPharmacyAction(action).fold(
                onSuccess = { value ->
                    value.optJSONObject("document")?.let { onSave(it) }
                    onStatus("Stock adjusted.")
                },
                onFailure = { onStatus("⚠ ${it.message}") },
            )
        }) {
            Text(stringResource(R.string.adjust_stock))
        }
        }
    }
}

