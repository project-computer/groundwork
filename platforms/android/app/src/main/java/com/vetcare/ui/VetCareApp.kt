package com.vetcare.ui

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
import android.net.Uri
import android.provider.OpenableColumns
import android.util.Base64
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.clickable
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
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

private enum class Screen { Patients, Appointments, Visits, Pharmacy, Settings }

private fun newId(): String = UUID.randomUUID().toString()

private fun nowIso(): String = Instant.now().toString()

private fun arrayOf(doc: JSONObject, key: String): JSONArray =
    doc.optJSONArray(key) ?: JSONArray()

private fun addAudit(doc: JSONObject, action: String, entityType: String, entityId: String, summary: String) {
    val events = doc.optJSONArray("audit") ?: JSONArray().also { doc.put("audit", it) }
    events.put(
        0,
        JSONObject()
            .put("id", newId())
            .put("action", action)
            .put("entityType", entityType)
            .put("entityId", entityId)
            .put("summary", summary)
            .put("occurredAt", nowIso())
            .put("version", 1),
    )
}

/** Form time → RFC 3339 UTC. Accepts offset date-times and `YYYY-MM-DD HH:MM` (UTC). */
private fun parseFormTime(text: String): Result<String> {
    val trimmed = text.trim()
    try {
        return Result.success(OffsetDateTime.parse(trimmed).toInstant().toString())
    } catch (_: Exception) {
        // fall through to the naive form below
    }
    return try {
        val naive = LocalDateTime.parse(trimmed.replace(' ', 'T'))
        Result.success(naive.toInstant(ZoneOffset.UTC).toString())
    } catch (_: Exception) {
        Result.failure(IllegalArgumentException("Use YYYY-MM-DD HH:MM (UTC)"))
    }
}

private fun bahtToMinor(text: String): Result<Long> {
    val value = text.trim().toDoubleOrNull()
        ?: return Result.failure(IllegalArgumentException("“$text” is not an amount"))
    return Result.success(Math.round(value * 100.0))
}

@Composable
private fun Field(
    value: String,
    onValueChange: (String) -> Unit,
    label: String,
    modifier: Modifier = Modifier,
    singleLine: Boolean = true,
    minLines: Int = 1,
) {
    OutlinedTextField(
        value = value,
        onValueChange = onValueChange,
        label = { Text(label) },
        modifier = modifier.fillMaxWidth(),
        singleLine = singleLine,
        minLines = minLines,
        maxLines = if (singleLine) 1 else 5,
    )
}

@Composable
private fun Selector(
    options: List<String>,
    selectedIndex: Int,
    onSelect: (Int) -> Unit,
    label: String,
) {
    var expanded by remember { mutableStateOf(false) }
    Column {
        Text(label, style = MaterialTheme.typography.labelMedium)
        Button(onClick = { expanded = true }) {
            Text(options.getOrElse(selectedIndex) { options.firstOrNull() ?: "—" })
        }
        DropdownMenu(expanded = expanded, onDismissRequest = { expanded = false }) {
            options.forEachIndexed { index, option ->
                DropdownMenuItem(
                    text = { Text(option) },
                    onClick = {
                        onSelect(index)
                        expanded = false
                    },
                )
            }
        }
    }
}

private fun findPatient(doc: JSONObject, query: String): JSONObject? {
    val patients = arrayOf(doc, "patients")
    for (i in 0 until patients.length()) {
        val patient = patients.getJSONObject(i)
        if (patient.optString("mrn") == query.trim() || patient.optString("name") == query.trim()) {
            return patient
        }
    }
    return null
}

private fun patientLabel(doc: JSONObject, patientId: String): String {
    val patients = arrayOf(doc, "patients")
    for (i in 0 until patients.length()) {
        val patient = patients.getJSONObject(i)
        if (patient.optString("id") == patientId) return patient.optString("name")
    }
    return ""
}

private fun blankVisit(id: String, patientId: String, openedAt: String): JSONObject =
    JSONObject()
        .put("id", id)
        .put("patientId", patientId)
        .put("openedAt", openedAt)
        .put("cc", "")
        .put("hx", "")
        .put(
            "pe",
            JSONObject()
                .put("weightKg", "").put("tempC", "").put("heartRate", "")
                .put("respRate", "").put("notes", ""),
        )
        .put("assessment", JSONObject().put("notes", "").put("diagnoses", JSONArray()))
        .put("tx", JSONObject().put("items", JSONArray()))
        .put("rx", JSONObject().put("items", JSONArray()))
        .put("plan", JSONObject().put("text", ""))
        .put("version", 1)

@Composable
fun VetCareApp() {
    val context = LocalContext.current
    val engine = remember { Engine(context) }
    DisposableEffect(engine) { onDispose { engine.close() } }

    val initialClinic = remember { engine.loadClinic() }
    val initialPharmacy = remember { engine.loadPharmacy() }
    var clinic by remember { mutableStateOf(initialClinic.getOrNull()) }
    var pharmacy by remember { mutableStateOf(initialPharmacy.getOrNull()) }
    var loadFailed by remember {
        mutableStateOf(initialClinic.isFailure || initialPharmacy.isFailure)
    }
    var screen by remember { mutableStateOf(Screen.Patients) }
    var pendingVisitId by remember { mutableStateOf<String?>(null) }
    var status by remember {
        mutableStateOf(
            if (loadFailed) {
                "⚠ Could not load the clinic records (" +
                    (initialClinic.exceptionOrNull() ?: initialPharmacy.exceptionOrNull())?.message +
                    "). Your data is untouched — restart the app to retry."
            } else {
                ""
            },
        )
    }

    fun saveClinic(doc: JSONObject) {
        engine.saveClinic(doc).fold(
            onSuccess = {
                clinic = engine.loadClinic().getOrNull() ?: doc // just saved; reload keeps it fresh
                status = "Saved."
            },
            onFailure = { status = "⚠ ${it.message}" },
        )
    }

    fun savePharmacy(doc: JSONObject) {
        engine.savePharmacy(doc).fold(
            onSuccess = {
                pharmacy = engine.loadPharmacy().getOrNull() ?: doc // just saved; reload keeps it fresh
                status = "Saved."
            },
            onFailure = { status = "⚠ ${it.message}" },
        )
    }

    val clinicDoc = clinic
    val setupComplete = clinicDoc?.optJSONObject("clinic")?.optBoolean("setupComplete") == true

    if (!setupComplete) {
        var name by remember { mutableStateOf("") }
        var timezone by remember { mutableStateOf("Asia/Bangkok") }
        var pharmacyName by remember { mutableStateOf("") }
        Surface(modifier = Modifier.fillMaxSize()) {
            Column(
                modifier = Modifier.fillMaxSize().padding(24.dp).verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Text(stringResource(R.string.welcome_title), style = MaterialTheme.typography.headlineMedium)
                Text(stringResource(R.string.welcome_body))
                Field(name, { name = it }, "Clinic name")
                Field(timezone, { timezone = it }, "Timezone")
                Field(pharmacyName, { pharmacyName = it }, "Pharmacy name (optional)")
                if (status.isNotEmpty()) Text(status)
                Button(onClick = {
                    if (loadFailed) {
                        status = "⚠ Records failed to load — restart the app instead of overwriting them."
                        return@Button
                    }
                    val tz = timezone.trim().ifEmpty { "Asia/Bangkok" }
                    val clinicNew = try {
                        engine.newClinicDocument(newId(), name.trim(), tz)
                    } catch (error: Exception) {
                        status = "⚠ ${error.message}"
                        return@Button
                    }
                    val pharmacyNew = try {
                        engine.newPharmacyDocument(
                            newId(),
                            pharmacyName.trim().ifEmpty { "${name.trim()} Pharmacy" },
                            tz,
                        )
                    } catch (error: Exception) {
                        status = "⚠ ${error.message}"
                        return@Button
                    }
                    engine.saveClinic(clinicNew).fold(
                        onSuccess = {
                            engine.savePharmacy(pharmacyNew).fold(
                                onSuccess = {
                                    clinic = engine.loadClinic().getOrNull()
                                    pharmacy = engine.loadPharmacy().getOrNull()
                                    loadFailed = false
                                    status = "Clinic created."
                                },
                                onFailure = { status = "⚠ ${it.message}" },
                            )
                        },
                        onFailure = { status = "⚠ ${it.message}" },
                    )
                }) {
                    Text("Create clinic")
                }
            }
        }
        return
    }

    val currentClinic = clinicDoc ?: JSONObject()
    val currentPharmacy = pharmacy ?: JSONObject()

    Scaffold(
        bottomBar = {
            Surface {
                Row(modifier = Modifier.fillMaxWidth().padding(horizontal = 4.dp)) {
                    listOf(
                        Screen.Patients to stringResource(R.string.nav_patients),
                        Screen.Appointments to stringResource(R.string.nav_appointments),
                        Screen.Visits to stringResource(R.string.nav_visits),
                        Screen.Pharmacy to stringResource(R.string.nav_pharmacy),
                        Screen.Settings to stringResource(R.string.nav_settings),
                    ).forEach { (target, labelText) ->
                        TextButton(
                            onClick = { screen = target },
                            modifier = Modifier.weight(1f),
                        ) {
                            Text(
                                labelText,
                                fontWeight = if (screen == target) FontWeight.Bold else FontWeight.Normal,
                                style = MaterialTheme.typography.labelSmall,
                            )
                        }
                    }
                }
            }
        },
    ) { padding ->
        Column(modifier = Modifier.padding(padding).padding(16.dp)) {
            if (status.isNotEmpty()) {
                Text(status, modifier = Modifier.padding(bottom = 8.dp))
            }
            when (screen) {
                Screen.Patients -> PatientsScreen(engine, currentClinic, ::saveClinic, { status = it }) { visitId ->
                    pendingVisitId = visitId
                    screen = Screen.Visits
                }
                Screen.Appointments -> AppointmentsScreen(engine, currentClinic, ::saveClinic, { status = it }) { visitId ->
                    pendingVisitId = visitId
                    screen = Screen.Visits
                }
                Screen.Visits -> VisitsScreen(engine, currentClinic, ::saveClinic, { status = it }, pendingVisitId) { pendingVisitId = null }
                Screen.Pharmacy -> PharmacyScreen(engine, currentPharmacy, ::savePharmacy) { status = it }
                Screen.Settings -> SettingsScreen(
                    engine = engine,
                    clinic = currentClinic,
                    pharmacy = currentPharmacy,
                    onSaveClinic = ::saveClinic,
                    onSavePharmacy = ::savePharmacy,
                    onRestored = { message ->
                        clinic = engine.loadClinic().getOrNull()
                        pharmacy = engine.loadPharmacy().getOrNull()
                        status = message
                    },
                    onStatus = { status = it },
                )
            }
        }
    }
}

@Composable
private fun PatientsScreen(
    engine: Engine,
    doc: JSONObject,
    onSave: (JSONObject) -> Unit,
    onStatus: (String) -> Unit,
    onStartVisit: (String) -> Unit,
) {
    val context = LocalContext.current
    var query by remember { mutableStateOf("") }
    var name by remember { mutableStateOf("") }
    var speciesIndex by remember { mutableStateOf(0) }
    var sexIndex by remember { mutableStateOf(0) }
    var breed by remember { mutableStateOf("") }
    var birthDate by remember { mutableStateOf("") }
    var ownerName by remember { mutableStateOf("") }
    var ownerPhone by remember { mutableStateOf("") }
    var selectedPatientId by remember { mutableStateOf<String?>(null) }

    val species = listOf("Dog", "Cat", "Rabbit", "Bird", "Other")
    val sexes = listOf("Male", "Female", "Male (neutered)", "Female (spayed)", "Unknown")
    val patients = arrayOf(doc, "patients")
    val owners = arrayOf(doc, "owners")
    val visits = arrayOf(doc, "visits")
    val attachments = arrayOf(doc, "attachments")

    fun selectedPatient(): JSONObject? {
        val id = selectedPatientId ?: return null
        for (i in 0 until patients.length()) {
            val patient = patients.getJSONObject(i)
            if (patient.optString("id") == id) return patient
        }
        return null
    }

    val attachLauncher = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri: Uri? ->
        val patient = selectedPatient()
        if (uri == null || patient == null) return@rememberLauncherForActivityResult
        try {
            val bytes = context.contentResolver.openInputStream(uri)?.readBytes()
                ?: throw IllegalStateException("could not read the selected file")
            val mime = context.contentResolver.getType(uri) ?: "application/octet-stream"
            val kind = if (mime.startsWith("image/")) "photo" else "document"
            var caption = "attachment"
            context.contentResolver.query(uri, null, null, null, null)?.use { cursor ->
                if (cursor.moveToFirst()) {
                    val nameIndex = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                    if (nameIndex >= 0) caption = cursor.getString(nameIndex) ?: caption
                }
            }
            val dataUrl = "data:$mime;base64," + Base64.encodeToString(bytes, Base64.NO_WRAP)
            val attachmentId = newId()
            val key = engine.call(
                "savePhoto",
                JSONObject().put("id", attachmentId).put("dataUrl", dataUrl),
            )
            if (!key.optBoolean("ok")) {
                onStatus("⚠ ${key.optString("error", "attach failed")}")
                return@rememberLauncherForActivityResult
            }
            attachments.put(
                JSONObject()
                    .put("id", attachmentId)
                    .put("patientId", patient.optString("id"))
                    .put("kind", kind)
                    .put("caption", caption)
                    .put("mime", mime)
                    .put("bytes", bytes.size)
                    .put("storage", "local-file")
                    .put("storageKey", key.optString("value"))
                    .put("createdAt", nowIso()),
            )
            doc.put("attachments", attachments)
            addAudit(doc, "attachment.add", "Attachment", attachmentId, "Attached a file")
            onSave(doc)
            onStatus("File attached.")
        } catch (error: Exception) {
            onStatus("⚠ ${error.message}")
        }
    }

    Column(modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Text(stringResource(R.string.nav_patients), style = MaterialTheme.typography.headlineSmall)
        Field(query, { query = it }, "Search by name or MRN")
        for (i in 0 until patients.length()) {
            val patient = patients.getJSONObject(i)
            val mrn = patient.optString("mrn")
            val patientName = patient.optString("name")
            if (query.isBlank() || patientName.contains(query, true) || mrn.contains(query, true)) {
                var owner = ""
                for (j in 0 until owners.length()) {
                    val candidate = owners.getJSONObject(j)
                    if (candidate.optString("id") == patient.optString("ownerId")) {
                        owner = candidate.optString("name")
                    }
                }
                Text(
                    "$patientName · $mrn · ${patient.optString("species")} ${patient.optString("breed")} · $owner",
                    modifier = Modifier.fillMaxWidth().clickable { selectedPatientId = patient.optString("id") }.padding(vertical = 4.dp),
                )
            }
        }
        val selected = selectedPatient()
        if (selected != null) {
            Text("Patient profile", fontWeight = FontWeight.Bold)
            var ownerJson = JSONObject()
            for (j in 0 until owners.length()) {
                val candidate = owners.getJSONObject(j)
                if (candidate.optString("id") == selected.optString("ownerId")) ownerJson = candidate
            }
            Text(
                "${selected.optString("name")} · ${selected.optString("mrn")} · ${selected.optString("species")} ${selected.optString("breed")}\n" +
                    "Sex ${selected.optString("sex")} · Born ${selected.optString("birthDate")} · Weight ${selected.optString("weightKg")} · Chip ${selected.optString("microchip")}\n" +
                    "Owner: ${ownerJson.optString("name")} · ${ownerJson.optString("phone")} · ${ownerJson.optString("email")}",
            )
            Text("Visit history", fontWeight = FontWeight.Bold)
            for (i in 0 until visits.length()) {
                val visit = visits.getJSONObject(i)
                if (visit.optString("patientId") == selected.optString("id")) {
                    Text("• ${visit.optString("openedAt")} — ${visit.optString("cc")}")
                }
            }
            Text("Files", fontWeight = FontWeight.Bold)
            for (i in 0 until attachments.length()) {
                val attachment = attachments.getJSONObject(i)
                if (attachment.optString("patientId") == selected.optString("id")) {
                    Row(verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
                        Text(
                            "• ${attachment.optString("caption")} · ${attachment.optString("kind")} · ${attachment.optInt("bytes")} bytes",
                            modifier = Modifier.weight(1f),
                        )
                        TextButton(onClick = {
                            val key = attachment.optString("storageKey")
                            if (key.isNotEmpty()) {
                                engine.call("deletePhoto", JSONObject().put("key", key))
                            }
                            engine.call("deletePhoto", JSONObject().put("key", attachment.optString("id")))
                            val kept = JSONArray()
                            for (j in 0 until attachments.length()) {
                                val other = attachments.getJSONObject(j)
                                if (other.optString("id") != attachment.optString("id")) kept.put(other)
                            }
                            doc.put("attachments", kept)
                            addAudit(doc, "attachment.remove", "Attachment", attachment.optString("id"), "Removed attachment")
                            onSave(doc)
                        }) { Text("Delete") }
                    }
                }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Button(onClick = { attachLauncher.launch("*/*") }) { Text("Attach file") }
                Button(onClick = {
                    val action = JSONObject()
                        .put("type", "visit.start")
                        .put("patientId", selected.optString("id"))
                    engine.applyClinicAction(action).fold(
                        onSuccess = { value ->
                            val newDoc = value.optJSONObject("document")
                            val visitId = value.optJSONObject("result")?.optString("visitId") ?: ""
                            if (newDoc != null && visitId.isNotEmpty()) {
                                onSave(newDoc)
                                onStartVisit(visitId)
                            } else {
                                onStatus("⚠ core returned no visit")
                            }
                        },
                        onFailure = { onStatus("⚠ ${it.message}") },
                    )
                }) { Text(stringResource(R.string.start_visit)) }
            }
        }
        Text("Register a patient", fontWeight = FontWeight.Bold)
        Field(name, { name = it }, "Patient name")
        Selector(species, speciesIndex, { speciesIndex = it }, "Species")
        Field(breed, { breed = it }, "Breed")
        Selector(sexes, sexIndex, { sexIndex = it }, "Sex")
        Field(birthDate, { birthDate = it }, "Birth date (YYYY-MM-DD, optional)")
        Field(ownerName, { ownerName = it }, "Owner name")
        Field(ownerPhone, { ownerPhone = it }, "Owner phone")
        Button(onClick = {
            if (name.isBlank() || ownerPhone.isBlank()) {
                onStatus("⚠ Patient name and owner phone are required.")
                return@Button
            }
            val year = Calendar.getInstance().get(Calendar.YEAR)
            val action = JSONObject()
                .put("type", "patient.register")
                .put("ownerName", ownerName.trim())
                .put("ownerPhone", ownerPhone.trim())
                .put(
                    "patient",
                    JSONObject()
                        .put("name", name.trim())
                        .put("species", species[speciesIndex])
                        .put("breed", breed.trim())
                        .put("sex", sexes[sexIndex])
                        .put("birthDate", birthDate.trim())
                        .put("weightKg", ""),
                )
                .put("year", year)
            engine.applyClinicAction(action).fold(
                onSuccess = { value ->
                    val newDoc = value.optJSONObject("document")
                    val mrn = value.optJSONObject("result")?.optString("mrn") ?: ""
                    if (newDoc != null) {
                        onSave(newDoc)
                        onStatus("Registered with MRN $mrn.")
                    } else {
                        onStatus("⚠ core returned no document")
                    }
                },
                onFailure = { onStatus("⚠ ${it.message}") },
            )
        }) {
            Text(stringResource(R.string.register_patient))
        }
    }
}

@Composable
private fun AppointmentsScreen(
    engine: Engine,
    doc: JSONObject,
    onSave: (JSONObject) -> Unit,
    onStatus: (String) -> Unit,
    onVisitStarted: (String) -> Unit,
) {
    var patientQuery by remember { mutableStateOf("") }
    var whenText by remember { mutableStateOf("") }
    var durationText by remember { mutableStateOf("30") }
    var vetName by remember { mutableStateOf("") }
    var reason by remember { mutableStateOf("") }
    var clashWarning by remember { mutableStateOf("") }
    var clashAcked by remember { mutableStateOf(false) }
    var walkPatient by remember { mutableStateOf("") }
    var walkReason by remember { mutableStateOf("") }

    val appointmentsArray = arrayOf(doc, "appointments")
    val appointments = (0 until appointmentsArray.length())
        .map { appointmentsArray.getJSONObject(it) }
        .sortedBy { it.optString("startsAt") }
    val patients = arrayOf(doc, "patients")
    val waiting = appointments.count { it.optString("status") == "checked_in" }

    fun transition(appointment: JSONObject, to: String) {
        val action = JSONObject()
            .put("type", "appointment.transition")
            .put("appointmentId", appointment.optString("id"))
            .put("to", to)
        engine.applyClinicAction(action).fold(
            onSuccess = { value ->
                val newDoc = value.optJSONObject("document")
                val visitId = value.optJSONObject("result")?.optString("visitId")?.takeIf { it.isNotEmpty() }
                if (newDoc != null) onSave(newDoc)
                if (visitId != null) {
                    onVisitStarted(visitId)
                } else {
                    onStatus("Appointment → $to.")
                }
            },
            onFailure = { onStatus("⚠ ${it.message}") },
        )
    }

    Column(modifier = Modifier.fillMaxSize(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Text(stringResource(R.string.nav_appointments), style = MaterialTheme.typography.headlineSmall)
        Text("Waiting queue: $waiting checked in")
        LazyColumn(modifier = Modifier.weight(1f)) {
            itemsIndexed(appointments) { _, appointment ->
                Column(modifier = Modifier.padding(vertical = 4.dp)) {
                    Text(
                        "${appointment.optString("startsAt")} · ${patientLabel(doc, appointment.optString("patientId"))} · " +
                            "${appointment.optString("status")} · ${appointment.optString("vetName")} — ${appointment.optString("reason")}",
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        val status = appointment.optString("status")
                        val actions = when (status) {
                            "booked" -> listOf("Check in" to "checked_in", "Cancel" to "cancelled")
                            "checked_in" -> listOf("Start visit" to "in_consult", "No-show" to "no_show")
                            "in_consult" -> listOf("Complete" to "completed")
                            else -> emptyList()
                        }
                        for ((label, to) in actions) {
                            TextButton(onClick = { transition(appointment, to) }) { Text(label) }
                        }
                    }
                }
            }
        }
        Text("Book appointment", fontWeight = FontWeight.Bold)
        Field(patientQuery, { patientQuery = it }, "Patient MRN or name")
        Field(whenText, { whenText = it }, "Date/time (YYYY-MM-DD HH:MM, UTC)")
        Field(durationText, { durationText = it }, "Duration (minutes)")
        Field(vetName, { vetName = it }, "Veterinarian name")
        Field(reason, { reason = it }, "Reason")
        if (clashWarning.isNotEmpty()) Text(clashWarning)
        Button(onClick = {
            val patient = findPatient(doc, patientQuery)
            if (patient == null) {
                onStatus("⚠ No patient matches that MRN or name.")
                return@Button
            }
            val startsAt = parseFormTime(whenText).getOrElse {
                onStatus("⚠ ${it.message}")
                return@Button
            }
            val action = JSONObject()
                .put("type", "appointment.book")
                .put("patientId", patient.optString("id"))
                .put("startsAt", startsAt)
                .put("durationMin", durationText.toIntOrNull() ?: 30)
                .put("reason", reason.trim())
                .put("vetName", vetName.trim())
                .put("allowClash", clashAcked)
            engine.applyClinicAction(action).fold(
                onSuccess = { value ->
                    val newDoc = value.optJSONObject("document")
                    clashAcked = false
                    clashWarning = ""
                    if (newDoc != null) onSave(newDoc)
                    onStatus("Appointment booked.")
                },
                onFailure = { error ->
                    if (error.message?.contains("appointment_clash") == true) {
                        clashAcked = true
                        clashWarning = "⚠ ${error.message} — tap Book again to book anyway."
                    } else {
                        onStatus("⚠ ${error.message}")
                    }
                },
            )
        }) {
            Text(stringResource(R.string.book_appointment))
        }
        Text("Walk-in (checked in now)", fontWeight = FontWeight.Bold)
        Field(walkPatient, { walkPatient = it }, "Patient MRN or name")
        Field(walkReason, { walkReason = it }, "Reason")
        Button(onClick = {
            val patient = findPatient(doc, walkPatient)
            if (patient == null) {
                onStatus("⚠ No patient matches that MRN or name.")
                return@Button
            }
            val action = JSONObject()
                .put("type", "appointment.walkIn")
                .put("patientId", patient.optString("id"))
                .put("reason", walkReason.trim())
            engine.applyClinicAction(action).fold(
                onSuccess = { value ->
                    val newDoc = value.optJSONObject("document")
                    if (newDoc != null) onSave(newDoc)
                    onStatus("Walk-in checked in (waiting queue).")
                },
                onFailure = { onStatus("⚠ ${it.message}") },
            )
        }) {
            Text(stringResource(R.string.walk_in))
        }
        Text(
            "Lifecycle: booked → checked_in → in_consult → completed (cancelled/no_show exits).",
            style = MaterialTheme.typography.bodySmall,
        )
    }
}

@Composable
private fun VisitsScreen(
    engine: Engine,
    doc: JSONObject,
    onSave: (JSONObject) -> Unit,
    onStatus: (String) -> Unit,
    initialVisitId: String?,
    onConsumedVisit: () -> Unit,
) {
    var patientQuery by remember { mutableStateOf("") }
    var currentVisitId by remember { mutableStateOf<String?>(null) }
    var cc by remember { mutableStateOf("") }
    var hx by remember { mutableStateOf("") }
    var peWeight by remember { mutableStateOf("") }
    var peTemp by remember { mutableStateOf("") }
    var peHeartRate by remember { mutableStateOf("") }
    var peRespRate by remember { mutableStateOf("") }
    var peNotes by remember { mutableStateOf("") }
    var assessmentNotes by remember { mutableStateOf("") }
    var plan by remember { mutableStateOf("") }
    var diagText by remember { mutableStateOf("") }
    var diagConfirmed by remember { mutableStateOf(false) }
    val diagnoses = remember { mutableStateListOf<JSONObject>() }
    var txText by remember { mutableStateOf("") }
    val treatments = remember { mutableStateListOf<JSONObject>() }
    var rxMed by remember { mutableStateOf("") }
    var rxDose by remember { mutableStateOf("") }
    var rxRoute by remember { mutableStateOf("") }
    val prescriptions = remember { mutableStateListOf<JSONObject>() }

    val visits = arrayOf(doc, "visits")

    fun openVisit(visit: JSONObject) {
        currentVisitId = visit.optString("id")
        cc = visit.optString("cc")
        hx = visit.optString("hx")
        val pe = visit.optJSONObject("pe") ?: JSONObject()
        peWeight = pe.optString("weightKg")
        peTemp = pe.optString("tempC")
        peHeartRate = pe.optString("heartRate")
        peRespRate = pe.optString("respRate")
        peNotes = pe.optString("notes")
        val assessment = visit.optJSONObject("assessment") ?: JSONObject()
        assessmentNotes = assessment.optString("notes")
        plan = visit.optJSONObject("plan")?.optString("text") ?: ""
        diagnoses.clear()
        val diagArray = assessment.optJSONArray("diagnoses") ?: JSONArray()
        for (i in 0 until diagArray.length()) diagnoses.add(diagArray.getJSONObject(i))
        treatments.clear()
        val txArray = visit.optJSONObject("tx")?.optJSONArray("items") ?: JSONArray()
        for (i in 0 until txArray.length()) treatments.add(txArray.getJSONObject(i))
        prescriptions.clear()
        val rxArray = visit.optJSONObject("rx")?.optJSONArray("items") ?: JSONArray()
        for (i in 0 until rxArray.length()) prescriptions.add(rxArray.getJSONObject(i))
    }

    androidx.compose.runtime.LaunchedEffect(initialVisitId) {
        if (initialVisitId != null) {
            for (i in 0 until visits.length()) {
                val visit = visits.getJSONObject(i)
                if (visit.optString("id") == initialVisitId) openVisit(visit)
            }
            onConsumedVisit()
        }
    }

    Column(
        modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Text(stringResource(R.string.nav_visits), style = MaterialTheme.typography.headlineSmall)
        for (i in 0 until visits.length()) {
            val visit = visits.getJSONObject(i)
            Column(modifier = Modifier.fillMaxWidth()) {
                Text(
                    "${patientLabel(doc, visit.optString("patientId"))} · ${visit.optString("openedAt")} — ${visit.optString("cc")}",
                )
                TextButton(onClick = { openVisit(visit) }) {
                    Text("Open encounter")
                }
            }
        }
        Field(patientQuery, { patientQuery = it }, "Patient MRN or name")
        Button(onClick = {
            val patient = findPatient(doc, patientQuery)
            if (patient == null) {
                onStatus("⚠ No patient matches that MRN or name.")
                return@Button
            }
            val action = JSONObject()
                .put("type", "visit.start")
                .put("patientId", patient.optString("id"))
            engine.applyClinicAction(action).fold(
                onSuccess = { value ->
                    val newDoc = value.optJSONObject("document")
                    val visitId = value.optJSONObject("result")?.optString("visitId") ?: ""
                    if (newDoc != null && visitId.isNotEmpty()) {
                        onSave(newDoc)
                        val newVisits = arrayOf(newDoc, "visits")
                        for (i in 0 until newVisits.length()) {
                            val created = newVisits.getJSONObject(i)
                            if (created.optString("id") == visitId) openVisit(created)
                        }
                        onStatus("Visit started — fill the encounter below and Save.")
                    } else {
                        onStatus("⚠ core returned no visit")
                    }
                },
                onFailure = { onStatus("⚠ ${it.message}") },
            )
        }) {
            Text(stringResource(R.string.start_visit))
        }
        Text("Encounter — CC · Hx · PE · Assessment · TX · RX · Plan", fontWeight = FontWeight.Bold)
        Field(cc, { cc = it }, "CC — chief complaint", singleLine = false, minLines = 2)
        Field(hx, { hx = it }, "Hx — history", singleLine = false, minLines = 2)
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            Field(peWeight, { peWeight = it }, "Weight kg", modifier = Modifier.weight(1f))
            Field(peTemp, { peTemp = it }, "Temp °C", modifier = Modifier.weight(1f))
            Field(peHeartRate, { peHeartRate = it }, "Heart rate", modifier = Modifier.weight(1f))
            Field(peRespRate, { peRespRate = it }, "Resp. rate", modifier = Modifier.weight(1f))
        }
        Field(peNotes, { peNotes = it }, "PE — examination notes", singleLine = false, minLines = 2)
        Field(assessmentNotes, { assessmentNotes = it }, "Assessment notes", singleLine = false, minLines = 2)
        for (diagnosis in diagnoses) {
            Text("• ${diagnosis.optString("text")} (${diagnosis.optString("status")})")
        }
        Field(diagText, { diagText = it }, "Diagnosis text")
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
            Text("Confirmed")
            androidx.compose.material3.Switch(checked = diagConfirmed, onCheckedChange = { diagConfirmed = it })
            Button(onClick = {
                if (diagText.isNotBlank()) {
                    diagnoses.add(
                        JSONObject()
                            .put("id", newId())
                            .put("text", diagText.trim())
                            .put("status", if (diagConfirmed) "confirmed" else "provisional"),
                    )
                    diagText = ""
                }
            }) { Text(stringResource(R.string.add_diagnosis)) }
        }
        for (treatment in treatments) {
            Text("• ${treatment.optString("description")}")
        }
        Field(txText, { txText = it }, "Treatment performed (TX)")
        Button(onClick = {
            if (txText.isNotBlank()) {
                treatments.add(JSONObject().put("id", newId()).put("description", txText.trim()))
                txText = ""
            }
        }) { Text(stringResource(R.string.add_treatment)) }
        for (prescription in prescriptions) {
            Text("• ${prescription.optString("medication")} ${prescription.optString("dose")} ${prescription.optString("route")}")
        }
        Field(rxMed, { rxMed = it }, "Medication (RX)")
        Field(rxDose, { rxDose = it }, "Dose")
        Field(rxRoute, { rxRoute = it }, "Route")
        Button(onClick = {
            if (rxMed.isNotBlank()) {
                prescriptions.add(
                    JSONObject()
                        .put("id", newId())
                        .put("medication", rxMed.trim())
                        .put("dose", rxDose.trim())
                        .put("route", rxRoute.trim())
                        .put("frequency", "")
                        .put("duration", ""),
                )
                rxMed = ""; rxDose = ""; rxRoute = ""
            }
        }) { Text(stringResource(R.string.add_prescription)) }
        Field(plan, { plan = it }, "Plan", singleLine = false, minLines = 2)
        Button(onClick = {
            val visitId = currentVisitId
            if (visitId == null) {
                onStatus("⚠ Start or open a visit first.")
                return@Button
            }
            var found = false
            for (i in 0 until visits.length()) {
                val visit = visits.getJSONObject(i)
                if (visit.optString("id") == visitId) {
                    found = true
                    visit.put("cc", cc)
                    visit.put("hx", hx)
                    visit.put(
                        "pe",
                        JSONObject()
                            .put("weightKg", peWeight).put("tempC", peTemp)
                            .put("heartRate", peHeartRate).put("respRate", peRespRate)
                            .put("notes", peNotes),
                    )
                    val diagArray = JSONArray()
                    for (diagnosis in diagnoses) diagArray.put(diagnosis)
                    visit.put(
                        "assessment",
                        JSONObject().put("notes", assessmentNotes).put("diagnoses", diagArray),
                    )
                    val txArray = JSONArray()
                    for (treatment in treatments) txArray.put(treatment)
                    visit.put("tx", JSONObject().put("items", txArray))
                    val rxArray = JSONArray()
                    for (prescription in prescriptions) rxArray.put(prescription)
                    visit.put("rx", JSONObject().put("items", rxArray))
                    val planObject = visit.optJSONObject("plan") ?: JSONObject()
                    planObject.put("text", plan)
                    visit.put("plan", planObject)
                    visit.put("version", visit.optInt("version", 1) + 1)
                }
            }
            if (!found) {
                onStatus("⚠ The current visit no longer exists.")
                return@Button
            }
            doc.put("visits", visits)
            onSave(doc)
            onStatus("Encounter saved.")
        }) {
            Text(stringResource(R.string.save_encounter))
        }
    }
}

@Composable
private fun PharmacyScreen(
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
                modifier = Modifier.padding(vertical = 2.dp),
            )
        }
        Text("Add product", fontWeight = FontWeight.Bold)
        Field(productName, { productName = it }, "Product name")
        Field(sku, { sku = it }, "SKU")
        Field(unit, { unit = it }, "Unit (bottle, tablet, …)")
        Field(buyText, { buyText = it }, "Purchase price (THB)")
        Field(sellText, { sellText = it }, "Selling price (THB)")
        Button(onClick = {
            val buy = bahtToMinor(buyText).getOrElse {
                onStatus("⚠ ${it.message}")
                return@Button
            }
            val sell = bahtToMinor(sellText).getOrElse {
                onStatus("⚠ ${it.message}")
                return@Button
            }
            val productId = newId()
            products.put(
                JSONObject()
                    .put("id", productId)
                    .put("name", productName.trim())
                    .put("sku", sku.trim())
                    .put("category", "general_retail")
                    .put("type", "retail")
                    .put("regulatory", "unclassified")
                    .put("unit", unit.trim())
                    .put("purchasePriceMinor", buy)
                    .put("sellingPriceMinor", sell)
                    .put("trackBatches", true)
                    .put("trackExpiry", true)
                    .put("minimumStock", 0)
                    .put("version", 1),
            )
            doc.put("products", products)
            addAudit(doc, "product.create", "Product", productId, "Added product")
            onSave(doc)
            onStatus("Product added.")
        }) {
            Text("Add product")
        }

        Text("Receive stock (batch + ledger movement)", fontWeight = FontWeight.Bold)
        if (productNames.isNotEmpty()) {
            Selector(productNames, receiveIndex, { receiveIndex = it }, "Product")
        }
        Field(supplierName, { supplierName = it }, "Supplier name")
        Field(batchNumber, { batchNumber = it }, "Batch / lot number")
        Field(expiry, { expiry = it }, "Expiry (YYYY-MM, optional)")
        Field(receiveQty, { receiveQty = it }, "Quantity")
        Field(unitCostText, { unitCostText = it }, "Unit cost (THB)")
        Button(onClick = {
            val product = products.optJSONObject(receiveIndex)
            if (product == null) {
                onStatus("⚠ Add a product first.")
                return@Button
            }
            val quantity = receiveQty.trim().toDoubleOrNull()?.takeIf { it > 0.0 }
            if (quantity == null) {
                onStatus("⚠ Quantity must be a positive number.")
                return@Button
            }
            val unitCost = bahtToMinor(unitCostText).getOrElse {
                onStatus("⚠ ${it.message}")
                return@Button
            }
            val suppliers = arrayOf(doc, "suppliers")
            var supplierId = ""
            if (supplierName.isNotBlank()) {
                for (i in 0 until suppliers.length()) {
                    val supplier = suppliers.getJSONObject(i)
                    if (supplier.optString("name") == supplierName.trim()) {
                        supplierId = supplier.optString("id")
                    }
                }
                if (supplierId.isEmpty()) {
                    supplierId = newId()
                    suppliers.put(
                        JSONObject().put("id", supplierId).put("name", supplierName.trim()).put("version", 1),
                    )
                    doc.put("suppliers", suppliers)
                }
            }
            val purchaseId = newId()
            val batchId = newId()
            val batch = JSONObject()
                .put("id", batchId)
                .put("productId", product.optString("id"))
                .put("batchNumber", batchNumber.trim())
                .put("receivedAt", nowIso())
                .put("unitCostMinor", unitCost)
                .put("purchaseId", purchaseId)
                .put("version", 1)
            if (expiry.isNotBlank()) batch.put("expiryDate", expiry.trim())
            arrayOf(doc, "batches").put(batch)
            doc.put("batches", arrayOf(doc, "batches"))
            arrayOf(doc, "purchases").put(
                JSONObject()
                    .put("id", purchaseId)
                    .put("supplierId", supplierId)
                    .put("invoiceNumber", "")
                    .put("receivedAt", nowIso())
                    .put(
                        "lines",
                        JSONArray().put(
                            JSONObject()
                                .put("productId", product.optString("id"))
                                .put("batchId", batchId)
                                .put("quantity", quantity)
                                .put("unitCostMinor", unitCost),
                        ),
                    )
                    .put("version", 1),
            )
            doc.put("purchases", arrayOf(doc, "purchases"))
            arrayOf(doc, "stockMovements").put(
                JSONObject()
                    .put("id", newId())
                    .put("productId", product.optString("id"))
                    .put("batchId", batchId)
                    .put("type", "purchase_received")
                    .put("quantityDelta", quantity)
                    .put("occurredAt", nowIso())
                    .put("sourceType", "purchase")
                    .put("sourceId", purchaseId)
                    .put("version", 1),
            )
            doc.put("stockMovements", arrayOf(doc, "stockMovements"))
            addAudit(doc, "purchase.receive", "Purchase", purchaseId, "Received stock")
            onSave(doc)
            onStatus("Stock received (FEFO batch created).")
        }) {
            Text("Receive stock")
        }

        Text("Sell / dispense (FEFO)", fontWeight = FontWeight.Bold)
        if (productNames.isNotEmpty()) {
            Selector(productNames, sellIndex, { sellIndex = it }, "Product")
        }
        Selector(listOf("Retail sale", "Clinical dispensing"), sellKindIndex, { sellKindIndex = it }, "Kind")
        Field(sellQty, { sellQty = it }, "Quantity")
        Button(onClick = {
            val product = products.optJSONObject(sellIndex)
            if (product == null) {
                onStatus("⚠ Add a product first.")
                return@Button
            }
            val quantity = sellQty.trim().toDoubleOrNull()?.takeIf { it > 0.0 }
            if (quantity == null) {
                onStatus("⚠ Quantity must be a positive number.")
                return@Button
            }
            val allocations = engine.allocateFefo(doc, product.optString("id"), quantity).getOrElse {
                onStatus("⚠ ${it.message}")
                return@Button
            }
            val (movementType, sourceType) = if (sellKindIndex == 0) {
                "retail_sale" to "sale"
            } else {
                "clinical_dispensing" to "dispensing"
            }
            val sourceId = newId()
            val movements = arrayOf(doc, "stockMovements")
            for (i in 0 until allocations.length()) {
                val allocation = allocations.getJSONObject(i)
                movements.put(
                    JSONObject()
                        .put("id", newId())
                        .put("productId", product.optString("id"))
                        .put("batchId", allocation.optString("batchId"))
                        .put("type", movementType)
                        .put("quantityDelta", -allocation.optDouble("quantity"))
                        .put("occurredAt", nowIso())
                        .put("sourceType", sourceType)
                        .put("sourceId", sourceId)
                        .put("version", 1),
                )
            }
            doc.put("stockMovements", movements)
            addAudit(doc, "stock.dispense", "Product", product.optString("id"), "Sold/dispensed stock")
            onSave(doc)
            onStatus("Stock moved (FEFO batches consumed).")
        }) {
            Text(stringResource(R.string.sell_dispense))
        }
        Text("Adjust stock", fontWeight = FontWeight.Bold)
        if (batchLabels.isNotEmpty()) {
            Selector(batchLabels, adjIndex, { adjIndex = it }, "Batch")
        }
        Field(adjDelta, { adjDelta = it }, "Quantity delta (e.g. -2 or 5)")
        Field(adjReason, { adjReason = it }, "Reason")
        Button(onClick = {
            val batchId = batchIds.getOrNull(adjIndex)
            if (batchId == null) {
                onStatus("⚠ Receive stock into a batch first.")
                return@Button
            }
            val delta = adjDelta.trim().toDoubleOrNull()
            if (delta == null) {
                onStatus("⚠ Delta must be a number.")
                return@Button
            }
            var productId = ""
            val batches = arrayOf(doc, "batches")
            for (i in 0 until batches.length()) {
                val batch = batches.getJSONObject(i)
                if (batch.optString("id") == batchId) productId = batch.optString("productId")
            }
            val currentQuantity = engine.batchQuantity(doc, batchId)
            val current = currentQuantity.getOrNull()
            if (current == null) {
                onStatus("⚠ ${currentQuantity.exceptionOrNull()?.message}")
                return@Button
            }
            if (current + delta < 0.0) {
                onStatus("⚠ Adjustment would drive this batch below zero.")
                return@Button
            }
            val movementId = newId()
            arrayOf(doc, "stockMovements").put(
                JSONObject()
                    .put("id", movementId)
                    .put("productId", productId)
                    .put("batchId", batchId)
                    .put("type", "stock_count")
                    .put("quantityDelta", delta)
                    .put("occurredAt", nowIso())
                    .put("sourceType", "adjustment")
                    .put("sourceId", movementId)
                    .put("reason", adjReason.trim())
                    .put("version", 1),
            )
            doc.put("stockMovements", arrayOf(doc, "stockMovements"))
            addAudit(doc, "stock.adjust", "Batch", batchId, "Adjusted stock")
            onSave(doc)
            onStatus("Stock adjusted.")
        }) {
            Text(stringResource(R.string.adjust_stock))
        }
    }
}

@Composable
private fun SettingsScreen(
    engine: Engine,
    clinic: JSONObject,
    pharmacy: JSONObject,
    onSaveClinic: (JSONObject) -> Unit,
    onSavePharmacy: (JSONObject) -> Unit,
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
    var syncBaseVersion by remember { mutableStateOf(syncSaved.optLong("baseVersion", 0)) }

    fun syncConfig(): JSONObject = JSONObject()
        .put("baseUrl", syncUrl.trim())
        .put("token", syncToken.trim())
        .put("clinicId", syncClinicId.trim())
        .put("deviceId", syncDeviceId.trim())
        .put("deviceName", syncDeviceName.trim())

    fun persistSync() {
        try {
            val saved = JSONObject()
                .put("baseUrl", syncUrl.trim())
                .put("token", syncToken.trim())
                .put("clinicId", syncClinicId.trim())
                .put("deviceId", syncDeviceId.trim())
                .put("deviceName", syncDeviceName.trim())
                .put("baseVersion", syncBaseVersion)
            syncFile.writeText(saved.toString())
        } catch (_: Exception) {
            // Status surfaces through the next sync attempt.
        }
    }

    val importLauncher = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri: Uri? ->
        if (uri == null) return@rememberLauncherForActivityResult
        scope.launch {
            try {
                val reply = withContext(Dispatchers.IO) {
                    val text = context.contentResolver.openInputStream(uri)?.bufferedReader()?.readText()
                        ?: throw IllegalStateException("could not read the selected file")
                    val payload = JSONObject()
                        .put("document", clinic)
                        .put("text", text)
                        .put("source", "a spreadsheet")
                    engine.call("importCsv", payload)
                }
                val imported = reply.optJSONObject("value")?.optJSONObject("document")
                if (reply.optBoolean("ok") && imported != null) {
                    val report = reply.optJSONObject("value")?.optJSONObject("report") ?: JSONObject()
                    onSaveClinic(imported)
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
        val reply = engine.call("missingPhotos", JSONObject().put("document", clinic))
        reply.optJSONArray("value")?.length() ?: 0
    }

    Column(
        modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Text(stringResource(R.string.nav_settings), style = MaterialTheme.typography.headlineSmall)
        Text("Clinic profile", fontWeight = FontWeight.Bold)
        Field(name, { name = it }, "Clinic name")
        Field(address, { address = it }, "Address")
        Field(phone, { phone = it }, "Phone")
        Field(email, { email = it }, "Email")
        Field(pharmacyName, { pharmacyName = it }, "Pharmacy name")
        Button(onClick = {
            clinicRecord.put("name", name.trim())
            clinicRecord.put("address", address.trim())
            clinicRecord.put("phone", phone.trim())
            clinicRecord.put("email", email.trim())
            clinicRecord.put("setupComplete", true)
            clinic.put("clinic", clinicRecord)
            pharmacyRecord.put("name", pharmacyName.trim())
            pharmacyRecord.put("setupComplete", true)
            pharmacy.put("pharmacy", pharmacyRecord)
            addAudit(clinic, "clinic.update", "Clinic", "clinic", "Updated clinic profile")
            onSaveClinic(clinic)
            onSavePharmacy(pharmacy)
            onStatus("Settings saved.")
        }) {
            Text("Save settings")
        }
        Text(
            "Database ${if (dbStatus.optBoolean("ok")) "healthy" else "needs attention"} · " +
                "$missing missing photo files · ${arrayOf(clinic, "patients").length()} patients · " +
                "${arrayOf(clinic, "visits").length()} visits",
        )
        Text("Backup (one ZIP: document + photos)", fontWeight = FontWeight.Bold)
        Field(backupPath, { backupPath = it }, "Backup file path")
        Button(onClick = {
            engine.backupCreate(clinic, backupPath.trim()).fold(
                onSuccess = { onStatus("Backup written to $backupPath.") },
                onFailure = { onStatus("⚠ ${it.message}") },
            )
        }) {
            Text("Create backup")
        }
        Button(onClick = {
            engine.backupRestore(backupPath.trim()).fold(
                onSuccess = { onRestored("Backup restored.") },
                onFailure = { onStatus("⚠ ${it.message}") },
            )
        }) {
            Text("Restore backup")
        }
        Button(onClick = {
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
        Text("Synchronization (server/)", fontWeight = FontWeight.Bold)
        Text("Share one clinic document between devices. Stored on this device only.")
        Field(syncUrl, { syncUrl = it }, "Server URL")
        Field(syncToken, { syncToken = it }, "Token (administrator or device)")
        Field(syncClinicId, { syncClinicId = it }, "Clinic ID")
        Field(syncDeviceId, { syncDeviceId = it }, "Device ID")
        Field(syncDeviceName, { syncDeviceName = it }, "Device name")
        Button(onClick = {
            persistSync()
            onStatus("Sync settings saved on this device.")
        }) { Text("Save sync settings") }
        Button(onClick = {
            val config = syncConfig()
            scope.launch {
                val reply = withContext(Dispatchers.IO) {
                    engine.call("syncRegisterDevice", JSONObject().put("config", config))
                }
                if (reply.optBoolean("ok")) {
                    onStatus("Device registered.")
                } else {
                    onStatus("⚠ ${reply.optString("error", "registration failed")}")
                }
            }
        }) { Text(stringResource(R.string.register_device)) }
        Button(onClick = {
            val payload = JSONObject()
                .put("config", syncConfig())
                .put("baseVersion", syncBaseVersion)
                .put("requestId", newId())
                .put("document", clinic)
            scope.launch {
                val reply = withContext(Dispatchers.IO) { engine.call("syncPush", payload) }
                if (reply.optBoolean("ok")) {
                    syncBaseVersion = reply.optJSONObject("value")?.optLong("version", syncBaseVersion) ?: syncBaseVersion
                    persistSync()
                    onStatus("Pushed to the sync server.")
                } else {
                    onStatus("⚠ ${reply.optString("error", "push failed")}")
                }
            }
        }) { Text(stringResource(R.string.sync_push)) }
        Button(onClick = {
            val payload = JSONObject().put("config", syncConfig()).put("since", 0)
            scope.launch {
                val reply = withContext(Dispatchers.IO) { engine.call("syncPull", payload) }
                val serverDoc = reply.optJSONObject("value")?.optJSONObject("document")
                if (reply.optBoolean("ok") && serverDoc != null) {
                    syncBaseVersion = reply.optJSONObject("value")?.optLong("version", syncBaseVersion) ?: syncBaseVersion
                    persistSync()
                    onSaveClinic(serverDoc)
                    onStatus("Server copy applied.")
                } else {
                    onStatus("⚠ ${reply.optString("error", "pull failed")}")
                }
            }
        }) { Text(stringResource(R.string.sync_pull)) }
        Text("Import — CSV spreadsheet (ownerName, ownerPhone, patientName, species, sex, visitAt, visitNote)", fontWeight = FontWeight.Bold)
        Button(onClick = { importLauncher.launch(arrayOf("text/*", "text/csv")) }) {
            Text(stringResource(R.string.import_csv))
        }
    }
}

// Referenced so the RFC 3339 formatter import stays honest for future
// locale-aware rendering; ISO_INSTANT formatting is used via Instant.
@Suppress("unused")
private val ISO_FORMATTER: DateTimeFormatter = DateTimeFormatter.ISO_INSTANT
