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
    var adjIndex by remember { mutableStateOf(0) }
    var adjDelta by remember { mutableStateOf("") }
    var adjReason by remember { mutableStateOf("") }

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
        batchLabels.add("$productNameForBatch · batch ${batch.optString("batchNumber")} · ${engine.batchQuantity(doc, batchId)}")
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
            Text(
                "${product.optString("name")} · SKU ${product.optString("sku")} · stock $stock ${product.optString("unit")}" +
                    if (lowStock) " · low stock" else "",
                modifier = Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surface, MaterialTheme.shapes.medium).border(BorderStroke(1.dp, MaterialTheme.colorScheme.outline), MaterialTheme.shapes.medium).padding(12.dp),
            )
        }
        SectionCard("Add product") {
        Field(productName, { productName = it }, "Product name")
        Field(sku, { sku = it }, "SKU")
        Field(unit, { unit = it }, "Unit (bottle, tablet, …)")
        Field(buyText, { buyText = it }, "Purchase price (THB)")
        Field(sellText, { sellText = it }, "Selling price (THB)")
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
            Text("Add product")
        }

        }
        SectionCard("Receive stock") {
        if (productNames.isNotEmpty()) {
            Selector(productNames, receiveIndex, { receiveIndex = it }, "Product")
        }
        Field(supplierName, { supplierName = it }, "Supplier name")
        Field(invoiceNumber, { invoiceNumber = it }, "Invoice number")
        Field(batchNumber, { batchNumber = it }, "Batch / lot number")
        Field(expiry, { expiry = it }, "Expiry (YYYY-MM)")
        Field(receiveQty, { receiveQty = it }, "Quantity")
        Field(unitCostText, { unitCostText = it }, "Unit cost (THB)")
        PrimaryButton(onClick = {
            val product = products.optJSONObject(receiveIndex)
            if (product == null) {
                onStatus("⚠ Add a product first.")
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
                .put("supplierName", supplierName.trim())
                .put("invoiceNumber", invoiceNumber.trim())
                .put("lines", org.json.JSONArray().put(line))
            engine.applyPharmacyAction(action).fold(
                onSuccess = { value ->
                    value.optJSONObject("document")?.let { onSave(it) }
                    onStatus("Stock received (FEFO batch created).")
                },
                onFailure = { onStatus("⚠ ${it.message}") },
            )
        }) {
            Text("Receive stock")
        }

        }
        SectionCard("Sell / dispense") {
        if (productNames.isNotEmpty()) {
            Selector(productNames, sellIndex, { sellIndex = it }, "Product")
        }
        Selector(listOf("Retail sale", "Clinical dispensing"), sellKindIndex, { sellKindIndex = it }, "Kind")
        Field(sellQty, { sellQty = it }, "Quantity")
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
        SectionCard("Adjust stock") {
        if (batchLabels.isNotEmpty()) {
            Selector(batchLabels, adjIndex, { adjIndex = it }, "Batch")
        }
        Field(adjDelta, { adjDelta = it }, "Quantity delta (e.g. -2 or 5)")
        Field(adjReason, { adjReason = it }, "Reason")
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

