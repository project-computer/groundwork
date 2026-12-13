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
fun SettingsScreen(
    engine: Engine,
    clinic: JSONObject,
    pharmacy: JSONObject,
    onAdoptClinic: (JSONObject) -> Unit,
    onAdoptPharmacy: (JSONObject) -> Unit,
    onRestored: (String) -> Unit,
    onStatus: (String) -> Unit,
) {
    val context = LocalContext.current
    val clinicRecord = clinic.optJSONObject("clinic") ?: JSONObject()
    val pharmacyRecord = pharmacy.optJSONObject("pharmacy") ?: JSONObject()
    var name by remember(clinicRecord) { mutableStateOf(clinicRecord.optString("name")) }
    var address by remember(clinicRecord) { mutableStateOf(clinicRecord.optString("address")) }
    var phone by remember(clinicRecord) { mutableStateOf(clinicRecord.optString("phone")) }
    var email by remember(clinicRecord) { mutableStateOf(clinicRecord.optString("email")) }
    var pharmacyName by remember(pharmacyRecord) { mutableStateOf(pharmacyRecord.optString("name")) }
    var backupPath by remember {
        mutableStateOf(File(context.filesDir, "vetcare-backup.zip").absolutePath)
    }
    val syncFile = File(context.filesDir, "sync-state.json")
    val scope = rememberCoroutineScope()
    val syncSaved: JSONObject = try {
        if (syncFile.exists()) JSONObject(syncFile.readText()) else JSONObject()
    } catch (_: Exception) {
        JSONObject()
    }
    var syncUrl by remember { mutableStateOf(syncSaved.optString("baseUrl")) }
    var syncToken by remember { mutableStateOf(syncSaved.optString("token")) }
    var syncClinicId by remember {
        mutableStateOf(
            syncSaved.optString("clinicId").ifEmpty {
                clinic.optJSONObject("clinic")?.optString("id") ?: ""
            },
        )
    }
    var syncDeviceId by remember {
        mutableStateOf(syncSaved.optString("deviceId").ifEmpty { newId() })
    }
    var syncDeviceName by remember { mutableStateOf(syncSaved.optString("deviceName", "Front desk")) }
    var snapshots by remember { mutableStateOf<List<JSONObject>>(emptyList()) }

    fun loadSnapshots() {
        scope.launch {
            val array = withContext(Dispatchers.IO) {
                engine.snapshots().getOrElse { org.json.JSONArray() }
            }
            val items = mutableListOf<JSONObject>()
            for (i in 0 until array.length()) items.add(array.getJSONObject(i))
            snapshots = items
        }
    }

    androidx.compose.runtime.LaunchedEffect(Unit) { loadSnapshots() }

    fun syncConfig(): JSONObject = JSONObject()
        .put("baseUrl", syncUrl.trim())
        .put("token", syncToken.trim())
        .put("clinicId", syncClinicId.trim())
        .put("deviceId", syncDeviceId.trim())
        .put("deviceName", syncDeviceName.trim())

    val importLauncher = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri: Uri? ->
        if (uri == null) return@rememberLauncherForActivityResult
        scope.launch {
            try {
                val reply = withContext(Dispatchers.IO) {
                    val text = context.contentResolver.openInputStream(uri)?.bufferedReader()?.readText()
                        ?: throw IllegalStateException("could not read the selected file")
                    val rows = engine.parseCsv(text).getOrElse {
                        throw IllegalStateException(it.message)
                    }
                    val action = JSONObject()
                        .put("type", "import.apply")
                        .put("rows", rows)
                        .put("source", "a spreadsheet")
                        .put("year", Calendar.getInstance().get(Calendar.YEAR))
                    engine.applyClinicAction(action).getOrElse { throw IllegalStateException(it.message) }
                }
                val imported = reply.optJSONObject("document")
                if (reply.optBoolean("ok") && imported != null) {
                    val report = reply.optJSONObject("result") ?: JSONObject()
                    onAdoptClinic(imported)
                    onStatus(
                        "Imported ${report.optInt("patientsAdded")} patients " +
                            "(${report.optInt("patientsSkipped")} skipped), ${report.optInt("visitsAdded")} visits; " +
                            "${report.optInt("ownersAdded")} owners added.",
                    )
                } else {
                    onStatus("⚠ ${reply.optString("error", "import failed")}")
                }
            } catch (error: Exception) {
                onStatus("⚠ ${error.message}")
            }
        }
    }
    val dbStatus = remember(engine) { engine.databaseStatus() }
    val missing = remember(engine, clinic) {
        engine.missingPhotos(clinic).getOrElse { org.json.JSONArray() }.length()
    }

    Column(
        modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Text(stringResource(R.string.nav_settings), style = MaterialTheme.typography.headlineSmall)
        SectionCard("Clinic profile") {
        Field(name, { name = it }, "Clinic name")
        Field(address, { address = it }, "Address")
        Field(phone, { phone = it }, "Phone")
        Field(email, { email = it }, "Email")
        Field(pharmacyName, { pharmacyName = it }, "Pharmacy name")
        PrimaryButton(onClick = {
            val clinicAction = JSONObject()
                .put("type", "clinic.update")
                .put(
                    "patch",
                    JSONObject()
                        .put("name", name.trim())
                        .put("address", address.trim())
                        .put("phone", phone.trim())
                        .put("email", email.trim())
                        .put("setupComplete", true),
                )
            val pharmacyAction = JSONObject()
                .put("type", "pharmacy.update")
                .put(
                    "patch",
                    JSONObject()
                        .put("name", pharmacyName.trim())
                        .put("setupComplete", true),
                )
            engine.applyClinicAction(clinicAction).fold(
                onSuccess = { clinicValue ->
                    clinicValue.optJSONObject("document")?.let { onAdoptClinic(it) }
                    engine.applyPharmacyAction(pharmacyAction).fold(
                        onSuccess = { pharmacyValue ->
                            pharmacyValue.optJSONObject("document")?.let { onAdoptPharmacy(it) }
                            onStatus("Settings saved.")
                        },
                        onFailure = { onStatus("⚠ ${it.message}") },
                    )
                },
                onFailure = { onStatus("⚠ ${it.message}") },
            )
        }) {
            Text("Save settings")
        }
        }
        Text(
            "Database ${if (dbStatus.optBoolean("ok")) "healthy" else "needs attention"} · " +
                "$missing missing photo files · ${arrayOf(clinic, "patients").length()} patients · " +
                "${arrayOf(clinic, "visits").length()} visits",
        )
        SectionCard("Backup") {
        Field(backupPath, { backupPath = it }, "Backup file path")
        PrimaryButton(onClick = {
            engine.backupCreate(clinic, backupPath.trim()).fold(
                onSuccess = { onStatus("Backup written to $backupPath.") },
                onFailure = { onStatus("⚠ ${it.message}") },
            )
        }) {
            Text("Create backup")
        }
        PrimaryButton(onClick = {
            engine.backupRestore(backupPath.trim()).fold(
                onSuccess = { onRestored("Backup restored.") },
                onFailure = { onStatus("⚠ ${it.message}") },
            )
        }) {
            Text("Restore backup")
        }
        PrimaryButton(onClick = {
            val target = File(backupPath.trim()).absoluteFile
            val jsonFile = File(target.parentFile, target.nameWithoutExtension + ".json")
            try {
                jsonFile.writeText(clinic.toString(2))
                onStatus("Records exported to ${jsonFile.absolutePath}.")
            } catch (error: Exception) {
                onStatus("⚠ ${error.message}")
            }
        }) {
            Text(stringResource(R.string.export_json))
        }
        }
        SectionCard("Daily snapshots") {
        for (snapshot in snapshots) {
            Row(verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
                Text(
                    "${snapshot.optString("file")} · ${snapshot.optJSONObject("manifest")?.optString("createdAt") ?: ""}",
                    modifier = Modifier.weight(1f),
                )
                TextButton(onClick = {
                    val path = snapshot.optString("path")
                    scope.launch {
                        val result = withContext(Dispatchers.IO) { engine.backupRestore(path) }
                        result.fold(
                            onSuccess = {
                                onRestored("Snapshot restored.")
                                loadSnapshots()
                            },
                            onFailure = { onStatus("⚠ ${it.message}") },
                        )
                    }
                }) { Text("Restore") }
            }
        }
        TextButton(onClick = { loadSnapshots() }) { Text("Refresh snapshots") }
        }
        SectionCard("Synchronization") {
        Text("Share one clinic document between devices. Stored on this device only.")
        Field(syncUrl, { syncUrl = it }, "Server URL")
        Field(syncToken, { syncToken = it }, "Token (administrator or device)")
        Field(syncClinicId, { syncClinicId = it }, "Clinic ID")
        Field(syncDeviceId, { syncDeviceId = it }, "Device ID")
        Field(syncDeviceName, { syncDeviceName = it }, "Device name")
        PrimaryButton(onClick = {
            engine.syncConfigure(syncConfig()).fold(
                onSuccess = { onStatus("Sync settings saved on this device.") },
                onFailure = { onStatus("⚠ ${it.message}") },
            )
        }) { Text("Save sync settings") }
        PrimaryButton(onClick = {
            engine.syncConfigure(syncConfig())
            scope.launch {
                val result = withContext(Dispatchers.IO) { engine.syncRegister() }
                result.fold(
                    onSuccess = { onStatus("Device registered.") },
                    onFailure = { onStatus("⚠ ${it.message}") },
                )
            }
        }) { Text(stringResource(R.string.register_device)) }
        PrimaryButton(onClick = {
            engine.syncConfigure(syncConfig())
            scope.launch {
                val result = withContext(Dispatchers.IO) { engine.syncPush() }
                result.fold(
                    onSuccess = { onStatus("Pushed to the sync server.") },
                    onFailure = { onStatus("⚠ ${it.message}") },
                )
            }
        }) { Text(stringResource(R.string.sync_push)) }
        PrimaryButton(onClick = {
            engine.syncConfigure(syncConfig())
            scope.launch {
                val result = withContext(Dispatchers.IO) { engine.syncPull(false) }
                result.fold(
                    onSuccess = { value ->
                        value.optJSONObject("document")?.let { onAdoptClinic(it) }
                        onStatus("Server copy applied.")
                    },
                    onFailure = { onStatus("⚠ ${it.message}") },
                )
            }
        }) { Text(stringResource(R.string.sync_pull)) }
        }
        SectionCard("Import CSV") {
        PrimaryButton(onClick = { importLauncher.launch(arrayOf("text/*", "text/csv")) }) {
            Text(stringResource(R.string.import_csv))
        }
        }
    }
}

