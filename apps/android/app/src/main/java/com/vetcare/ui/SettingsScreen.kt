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
    var syncConflict by remember { mutableStateOf<JSONObject?>(null) }
    var pendingImportRows by remember { mutableStateOf<JSONArray?>(null) }
    var pendingImportDocument by remember { mutableStateOf<JSONObject?>(null) }
    var pendingImportName by remember { mutableStateOf("") }
    var pendingImportSummary by remember { mutableStateOf("") }
    val wordPatients = stringResource(R.string.patients_word)
    val wordVisits = stringResource(R.string.visits_word)
    val wordAttachments = stringResource(R.string.attachments_word)
    val wordRowsReady = stringResource(R.string.rows_ready)

    fun refreshSyncState() {
        syncConflict = engine.syncState().optJSONObject("conflict")
    }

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

    androidx.compose.runtime.LaunchedEffect(Unit) {
        loadSnapshots()
        refreshSyncState()
    }

    fun syncConfig(): JSONObject = JSONObject()
        .put("baseUrl", syncUrl.trim())
        .put("token", syncToken.trim())
        .put("clinicId", syncClinicId.trim())
        .put("deviceId", syncDeviceId.trim())
        .put("deviceName", syncDeviceName.trim())

    // Import preview (web parity): pick a file, see what it holds, then
    // confirm. CSV and .xlsx (.xlsx is read into CSV text by xlsxToCsv)
    // go through the core's import.apply; a VetCare .json export goes
    // through import.merge (records that already exist are kept).
    val importLauncher = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri: Uri? ->
        if (uri == null) return@rememberLauncherForActivityResult
        scope.launch {
            try {
                val picked = withContext(Dispatchers.IO) {
                    val bytes = context.contentResolver.openInputStream(uri)?.readBytes()
                        ?: throw IllegalStateException("could not read the selected file")
                    var displayName = "import"
                    context.contentResolver.query(uri, null, null, null, null)?.use { cursor ->
                        if (cursor.moveToFirst()) {
                            val nameIndex = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                            if (nameIndex >= 0) displayName = cursor.getString(nameIndex) ?: displayName
                        }
                    }
                    Triple(displayName, bytes, context.contentResolver.getType(uri) ?: "")
                }
                val (fileName, bytes, mime) = picked
                val isXlsx = fileName.endsWith(".xlsx", true) ||
                    (bytes.size > 1 && bytes[0] == 'P'.code.toByte() && bytes[1] == 'K'.code.toByte())
                val asText = if (isXlsx) "" else bytes.decodeToString()
                val isJson = !isXlsx &&
                    (fileName.endsWith(".json", true) || mime.contains("json") || asText.trimStart().startsWith("{"))
                if (isJson) {
                    val document = JSONObject(asText)
                    val isClinicObject = document.opt("clinic") is JSONObject
                    val collectionsOk = listOf("owners", "patients", "appointments", "visits", "attachments", "audit")
                        .all { document.opt(it) is JSONArray }
                    if (!isClinicObject || !collectionsOk) {
                        throw IllegalStateException("That file is not a VetCare clinic document.")
                    }
                    pendingImportDocument = document
                    pendingImportRows = null
                    pendingImportName = fileName
                    pendingImportSummary = "${arrayOf(document, "patients").length()} $wordPatients · " +
                        "${arrayOf(document, "visits").length()} $wordVisits · " +
                        "${arrayOf(document, "attachments").length()} $wordAttachments"
                } else {
                    val csvText = if (isXlsx) {
                        xlsxToCsv(bytes).getOrElse { throw IllegalStateException(it.message) }
                    } else {
                        asText
                    }
                    val rows = engine.parseCsv(csvText).getOrElse {
                        throw IllegalStateException(it.message)
                    }
                    pendingImportRows = rows
                    pendingImportDocument = null
                    pendingImportName = fileName
                    pendingImportSummary = "${rows.length()} $wordRowsReady"
                }
            } catch (error: Exception) {
                onStatus("⚠ ${error.message}")
                pendingImportRows = null
                pendingImportDocument = null
                pendingImportName = ""
                pendingImportSummary = ""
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
        SectionCard(stringResource(R.string.clinic_profile)) {
        Field(name, { name = it }, stringResource(R.string.clinic_name))
        Field(address, { address = it }, stringResource(R.string.address))
        Field(phone, { phone = it }, stringResource(R.string.phone))
        Field(email, { email = it }, stringResource(R.string.email))
        Field(pharmacyName, { pharmacyName = it }, stringResource(R.string.pharmacy_name))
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
            Text(stringResource(R.string.save_settings))
        }
        }
        Text(
            "Database ${if (dbStatus.optBoolean("ok")) "healthy" else "needs attention"} · " +
                "$missing missing photo files · ${arrayOf(clinic, "patients").length()} patients · " +
                "${arrayOf(clinic, "visits").length()} visits",
        )
        SectionCard(stringResource(R.string.backup)) {
        Field(backupPath, { backupPath = it }, stringResource(R.string.backup_file_path))
        PrimaryButton(onClick = {
            engine.backupCreate(clinic, backupPath.trim()).fold(
                onSuccess = { onStatus("Backup written to $backupPath.") },
                onFailure = { onStatus("⚠ ${it.message}") },
            )
        }) {
            Text(stringResource(R.string.create_backup))
        }
        PrimaryButton(onClick = {
            engine.backupRestore(backupPath.trim()).fold(
                onSuccess = { onRestored("Backup restored.") },
                onFailure = { onStatus("⚠ ${it.message}") },
            )
        }) {
            Text(stringResource(R.string.restore_backup))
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
        SectionCard(stringResource(R.string.daily_snapshots)) {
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
                }) { Text(stringResource(R.string.restore)) }
            }
        }
        TextButton(onClick = { loadSnapshots() }) { Text(stringResource(R.string.refresh_snapshots)) }
        }
        SectionCard(stringResource(R.string.synchronization)) {
        syncConflict?.let { conflict ->
            Column(
                modifier = Modifier.background(
                    MaterialTheme.colorScheme.error.copy(alpha = 0.12f),
                    MaterialTheme.shapes.medium,
                ).padding(12.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Text(stringResource(R.string.sync_conflict_title), fontWeight = FontWeight.Bold)
                Text(stringResource(R.string.sync_conflict_body))
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    PrimaryButton(onClick = {
                        scope.launch {
                            try {
                                withContext(Dispatchers.IO) {
                                    engine.syncResolveKeepLocal().exceptionOrNull()?.let {
                                        throw IllegalStateException(it.message)
                                    }
                                    engine.syncPush().exceptionOrNull()?.let {
                                        throw IllegalStateException(it.message)
                                    }
                                }
                                refreshSyncState()
                                onStatus("This device's version pushed to the server.")
                            } catch (error: Exception) {
                                refreshSyncState()
                                onStatus("⚠ ${error.message}")
                            }
                        }
                    }) { Text(stringResource(R.string.keep_this_device)) }
                    PrimaryButton(onClick = {
                        scope.launch {
                            val result = withContext(Dispatchers.IO) { engine.syncPull(true) }
                            result.fold(
                                onSuccess = { value ->
                                    value.optJSONObject("document")?.let { onAdoptClinic(it) }
                                    refreshSyncState()
                                    onStatus("Server copy applied.")
                                },
                                onFailure = { error ->
                                    refreshSyncState()
                                    onStatus("⚠ ${error.message}")
                                },
                            )
                        }
                    }) { Text(stringResource(R.string.use_server_version)) }
                }
            }
        }
        Text("Share one clinic document between devices. Stored on this device only.")
        Field(syncUrl, { syncUrl = it }, stringResource(R.string.server_url))
        Field(syncToken, { syncToken = it }, stringResource(R.string.token_label))
        Field(syncClinicId, { syncClinicId = it }, stringResource(R.string.clinic_id))
        Field(syncDeviceId, { syncDeviceId = it }, stringResource(R.string.device_id))
        Field(syncDeviceName, { syncDeviceName = it }, stringResource(R.string.device_name))
        PrimaryButton(onClick = {
            engine.syncConfigure(syncConfig()).fold(
                onSuccess = { onStatus("Sync settings saved on this device.") },
                onFailure = { onStatus("⚠ ${it.message}") },
            )
        }) { Text(stringResource(R.string.save_sync_settings)) }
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
                    onSuccess = {
                        refreshSyncState()
                        onStatus("Pushed to the sync server.")
                    },
                    onFailure = { error ->
                        refreshSyncState()
                        onStatus("⚠ ${error.message}")
                    },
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
                        refreshSyncState()
                        onStatus("Server copy applied.")
                    },
                    onFailure = { error ->
                        refreshSyncState()
                        onStatus("⚠ ${error.message}")
                    },
                )
            }
        }) { Text(stringResource(R.string.sync_pull)) }
        }
        SectionCard(stringResource(R.string.import_records)) {
        Text(stringResource(R.string.import_hint))
        PrimaryButton(onClick = {
            importLauncher.launch(
                arrayOf(
                    "text/*", "text/csv", "application/json",
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    "application/octet-stream",
                )
            )
        }) {
            Text(stringResource(R.string.choose_file))
        }
        if (pendingImportName.isNotEmpty()) {
            Text(pendingImportName, fontWeight = FontWeight.Bold)
            Text(pendingImportSummary)
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                PrimaryButton(onClick = {
                    val rows = pendingImportRows
                    val document = pendingImportDocument
                    val sourceName = pendingImportName
                    scope.launch {
                        try {
                            val reply = withContext(Dispatchers.IO) {
                                val action = if (document != null) {
                                    JSONObject()
                                        .put("type", "import.merge")
                                        .put("document", document)
                                        .put("source", sourceName)
                                        .put("year", Calendar.getInstance().get(Calendar.YEAR))
                                } else {
                                    JSONObject()
                                        .put("type", "import.apply")
                                        .put("rows", rows ?: JSONArray())
                                        .put("source", sourceName)
                                        .put("year", Calendar.getInstance().get(Calendar.YEAR))
                                }
                                engine.applyClinicAction(action).getOrElse {
                                    throw IllegalStateException(it.message)
                                }
                            }
                            val imported = reply.optJSONObject("document")
                            if (imported != null) {
                                val report = reply.optJSONObject("result") ?: JSONObject()
                                onAdoptClinic(imported)
                                if (document != null) {
                                    onStatus(
                                        "Merged ${report.optInt("patientsAdded")} patients and " +
                                            "${report.optInt("visitsAdded")} visits; " +
                                            "${report.optInt("recordsKept")} records already existed and were kept.",
                                    )
                                } else {
                                    onStatus(
                                        "Imported ${report.optInt("patientsAdded")} patients " +
                                            "(${report.optInt("patientsSkipped")} skipped), ${report.optInt("visitsAdded")} visits; " +
                                            "${report.optInt("ownersAdded")} owners added.",
                                    )
                                }
                            } else {
                                onStatus("⚠ import returned no document")
                            }
                        } catch (error: Exception) {
                            onStatus("⚠ ${error.message}")
                        }
                        pendingImportRows = null
                        pendingImportDocument = null
                        pendingImportName = ""
                        pendingImportSummary = ""
                    }
                }) { Text(stringResource(R.string.import_action)) }
                TextButton(onClick = {
                    pendingImportRows = null
                    pendingImportDocument = null
                    pendingImportName = ""
                    pendingImportSummary = ""
                }) { Text(stringResource(R.string.cancel)) }
            }
        }
        }
    }
}

