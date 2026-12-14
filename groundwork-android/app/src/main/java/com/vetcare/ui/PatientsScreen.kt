package com.vetcare.ui
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.border
import androidx.compose.foundation.background

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Pets
import androidx.compose.material3.Button
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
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
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.drawscope.Stroke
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
fun PatientsScreen(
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
    var previewImage by remember { mutableStateOf<androidx.compose.ui.graphics.ImageBitmap?>(null) }
    val viewerScope = rememberCoroutineScope()
    var profileTab by remember { mutableStateOf(0) }
    val thumbnails = remember { mutableStateMapOf<String, androidx.compose.ui.graphics.ImageBitmap>() }
    var regWeight by remember { mutableStateOf("") }
    var regMicrochip by remember { mutableStateOf("") }
    var regAllergies by remember { mutableStateOf("") }
    var regAlerts by remember { mutableStateOf("") }
    var showEdit by remember { mutableStateOf(false) }
    var editName by remember { mutableStateOf("") }
    var editSpeciesIndex by remember { mutableStateOf(0) }
    var editBreed by remember { mutableStateOf("") }
    var editSexIndex by remember { mutableStateOf(0) }
    var editBirthDate by remember { mutableStateOf("") }
    var editWeight by remember { mutableStateOf("") }
    var editMicrochip by remember { mutableStateOf("") }
    var editAllergies by remember { mutableStateOf("") }
    var editAlerts by remember { mutableStateOf("") }

    fun splitListField(text: String): JSONArray {
        val array = JSONArray()
        text.split(",").map { it.trim() }.filter { it.isNotEmpty() }.forEach { array.put(it) }
        return array
    }

    fun joinListField(array: JSONArray?): String {
        if (array == null) return ""
        return (0 until array.length()).joinToString(", ") { array.optString(it) }
    }

    val species = listOf("Dog", "Cat", "Rabbit", "Bird", "Other")
    val sexes = listOf("Male", "Female", "Male (neutered)", "Female (spayed)", "Unknown")
    // Display labels are localized (web speciesLabel/sexLabel); the
    // stored/sent values stay the English enums above, by index.
    val speciesLabels = listOf(
        stringResource(R.string.dog), stringResource(R.string.cat),
        stringResource(R.string.rabbit), stringResource(R.string.bird),
        stringResource(R.string.other),
    )
    val sexLabels = listOf(
        stringResource(R.string.male), stringResource(R.string.female),
        stringResource(R.string.male_neutered), stringResource(R.string.female_spayed),
        stringResource(R.string.unknown),
    )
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

    // Photo thumbnails for the Files tab (web parity): sampled decode so
    // a room-sized photo library stays cheap to scroll.
    androidx.compose.runtime.LaunchedEffect(selectedPatientId, attachments.length()) {
        val patientId = selectedPatientId ?: return@LaunchedEffect
        for (i in 0 until attachments.length()) {
            val attachment = attachments.getJSONObject(i)
            if (attachment.optString("patientId") != patientId || attachment.optString("kind") != "photo") continue
            val key = attachment.optString("storageKey").ifEmpty { attachment.optString("id") }
            if (thumbnails.containsKey(key)) continue
            val bitmap = withContext(Dispatchers.IO) {
                val dataUrl = engine.loadPhoto(key).getOrElse { "" }
                val encoded = dataUrl.substringAfter(",", "")
                if (encoded.isEmpty()) null else {
                    val bytes = Base64.decode(encoded, Base64.DEFAULT)
                    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
                    BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
                    var sample = 1
                    while (bounds.outWidth / (sample * 2) >= 160 && bounds.outHeight / (sample * 2) >= 160) sample *= 2
                    val opts = BitmapFactory.Options().apply { inSampleSize = sample }
                    BitmapFactory.decodeByteArray(bytes, 0, bytes.size, opts)?.asImageBitmap()
                }
            }
            if (bitmap != null) thumbnails[key] = bitmap
        }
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
            val savedKey = engine.savePhoto(attachmentId, dataUrl).getOrElse {
                onStatus("⚠ ${it.message}")
                return@rememberLauncherForActivityResult
            }
            val record = JSONObject()
                .put("id", attachmentId)
                .put("patientId", patient.optString("id"))
                .put("kind", kind)
                .put("caption", caption)
                .put("mime", mime)
                .put("bytes", bytes.size)
                .put("storage", "local-file")
                .put("storageKey", savedKey)
                .put("createdAt", nowIso())
            val addAction = JSONObject()
                .put("type", "attachment.add")
                .put("attachment", record)
            engine.applyClinicAction(addAction).fold(
                onSuccess = { value ->
                    value.optJSONObject("document")?.let { onSave(it) }
                    onStatus("File attached.")
                },
                onFailure = { onStatus("⚠ ${it.message}") },
            )
            onStatus("File attached.")
        } catch (error: Exception) {
            onStatus("⚠ ${error.message}")
        }
    }

    Column(modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Text(stringResource(R.string.nav_patients), style = MaterialTheme.typography.headlineSmall)
        Field(query, { query = it }, stringResource(R.string.search_by_name_or_mrn))
        // Web stat chips: counts at a glance above the list.
        val alertsCount = (0 until patients.length()).count { index ->
            val alerts = patients.getJSONObject(index).optJSONArray("medicalAlerts")
            alerts != null && alerts.length() > 0
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            for (chipText in listOf(
                "${patients.length()} ${stringResource(R.string.patients_word)}",
                "${owners.length()} ${stringResource(R.string.owners_word)}",
                "$alertsCount ${stringResource(R.string.with_medical_alerts)}",
            )) {
                Box(
                    modifier = Modifier
                        .background(MaterialTheme.colorScheme.surface, RoundedCornerShape(50))
                        .border(BorderStroke(1.dp, MaterialTheme.colorScheme.outline), RoundedCornerShape(50))
                        .padding(horizontal = 10.dp, vertical = 4.dp),
                ) {
                    Text(
                        chipText,
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
        }
        if (patients.length() == 0) {
            // Web empty state: dashed-border card, paw badge, guidance.
            val outlineColor = MaterialTheme.colorScheme.outline
            Box(
                modifier = Modifier.fillMaxWidth()
                    .drawBehind {
                        drawRoundRect(
                            color = outlineColor,
                            style = Stroke(
                                width = 1.dp.toPx(),
                                pathEffect = PathEffect.dashPathEffect(floatArrayOf(12f, 10f)),
                            ),
                            cornerRadius = CornerRadius(12.dp.toPx()),
                        )
                    }
                    .background(MaterialTheme.colorScheme.surface, RoundedCornerShape(12.dp))
                    .padding(36.dp),
                contentAlignment = androidx.compose.ui.Alignment.Center,
            ) {
                Column(
                    horizontalAlignment = androidx.compose.ui.Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Box(
                        Modifier.size(44.dp)
                            .background(MaterialTheme.colorScheme.primaryContainer, RoundedCornerShape(22.dp)),
                        contentAlignment = androidx.compose.ui.Alignment.Center,
                    ) {
                        Icon(
                            Icons.Filled.Pets,
                            contentDescription = null,
                            tint = MaterialTheme.colorScheme.onPrimaryContainer,
                            modifier = Modifier.size(22.dp),
                        )
                    }
                    Text(stringResource(R.string.no_patients_yet), fontWeight = FontWeight.Bold)
                    Text(
                        stringResource(R.string.register_first_patient),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        textAlign = androidx.compose.ui.text.style.TextAlign.Center,
                    )
                }
            }
        }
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
                    modifier = Modifier.fillMaxWidth().clickable { selectedPatientId = patient.optString("id") }.background(MaterialTheme.colorScheme.surface, MaterialTheme.shapes.medium).border(BorderStroke(1.dp, MaterialTheme.colorScheme.outline), MaterialTheme.shapes.medium).padding(12.dp),
                )
            }
        }
        val selected = selectedPatient()
        if (selected != null) { SectionCard(stringResource(R.string.patient_profile)) {
            var ownerJson = JSONObject()
            for (j in 0 until owners.length()) {
                val candidate = owners.getJSONObject(j)
                if (candidate.optString("id") == selected.optString("ownerId")) ownerJson = candidate
            }
            // Web summary rule: absent optional values are omitted
            // instead of leaving dangling separators.
            val identityLine = listOf(
                selected.optString("name"),
                selected.optString("mrn"),
                listOf(selected.optString("species"), selected.optString("breed"))
                    .filter { it.isNotEmpty() }.joinToString(" "),
            ).filter { it.isNotEmpty() }.joinToString(" · ")
            val detailParts = listOf(
                "${stringResource(R.string.sex)} ${selected.optString("sex")}".takeIf { selected.optString("sex").isNotEmpty() },
                "${stringResource(R.string.birth_date)} ${selected.optString("birthDate")}".takeIf { selected.optString("birthDate").isNotEmpty() },
                "${stringResource(R.string.weight_kg)} ${selected.optString("weightKg")}".takeIf { selected.optString("weightKg").isNotEmpty() },
                "${stringResource(R.string.microchip)} ${selected.optString("microchip")}".takeIf { selected.optString("microchip").isNotEmpty() },
            ).filterNotNull()
            val ownerLine = listOf(
                ownerJson.optString("name"), ownerJson.optString("phone"), ownerJson.optString("email"),
            ).filter { it.isNotEmpty() }.joinToString(" · ")
            Text(
                listOf(
                    identityLine,
                    detailParts.joinToString(" · "),
                    if (ownerLine.isNotEmpty()) "${stringResource(R.string.owner)}: $ownerLine" else "",
                ).filter { it.isNotEmpty() }.joinToString("\n"),
            )
            val allergiesText = joinListField(selected.optJSONArray("allergies"))
            if (allergiesText.isNotEmpty()) {
                Text("${stringResource(R.string.allergies)}: $allergiesText")
            }
            val alertsText = joinListField(selected.optJSONArray("medicalAlerts"))
            if (alertsText.isNotEmpty()) {
                Text("${stringResource(R.string.medical_alerts)}: $alertsText")
            }
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                // Web header actions: Edit is the outline variant,
                // Start visit is the solid primary.
                Button(
                    onClick = {
                    editName = selected.optString("name")
                    editSpeciesIndex = species.indexOf(selected.optString("species")).coerceAtLeast(0)
                    editBreed = selected.optString("breed")
                    editSexIndex = sexes.indexOf(selected.optString("sex")).coerceAtLeast(0)
                    editBirthDate = selected.optString("birthDate")
                    editWeight = selected.optString("weightKg")
                    editMicrochip = selected.optString("microchip")
                    editAllergies = joinListField(selected.optJSONArray("allergies"))
                    editAlerts = joinListField(selected.optJSONArray("medicalAlerts"))
                    showEdit = true
                    },
                    shape = MaterialTheme.shapes.small,
                    colors = androidx.compose.material3.ButtonDefaults.buttonColors(
                        containerColor = MaterialTheme.colorScheme.surface,
                        contentColor = MaterialTheme.colorScheme.onSurface,
                    ),
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
                ) { Text(stringResource(R.string.edit)) }
                PrimaryButton(onClick = {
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
            // Profile tabs (web parity): Overview · Visit history ·
            // Documents & photos, instead of one stacked card.
            androidx.compose.material3.PrimaryScrollableTabRow(selectedTabIndex = profileTab) {
                listOf(R.string.overview, R.string.visit_history, R.string.files).forEachIndexed { index, res ->
                    androidx.compose.material3.Tab(
                        selected = profileTab == index,
                        onClick = { profileTab = index },
                        text = { Text(stringResource(res), maxLines = 1) },
                    )
                }
            }
            val patientVisits = (0 until visits.length()).map { visits.getJSONObject(it) }
                .filter { it.optString("patientId") == selected.optString("id") }
                .sortedByDescending { it.optString("openedAt") }
            when (profileTab) {
                0 -> {
                    Text(stringResource(R.string.recent_visits), fontWeight = FontWeight.Bold)
                    if (patientVisits.isEmpty()) {
                        Text(stringResource(R.string.no_visits_yet))
                    } else {
                        for (visit in patientVisits.take(3)) {
                            Column(modifier = Modifier.fillMaxWidth().clickable { onStartVisit(visit.optString("id")) }) {
                                Text("• ${visit.optString("openedAt").take(10)} — ${visit.optString("cc")}")
                                val followUp = visit.optJSONObject("plan")?.optString("followUpDate") ?: ""
                                if (followUp.isNotEmpty()) {
                                    Text("${stringResource(R.string.follow_up)} $followUp")
                                }
                            }
                        }
                    }
                    if (patientVisits.size > 3) {
                        TextButton(onClick = { profileTab = 1 }) { Text(stringResource(R.string.view_all)) }
                    }
                }
                1 -> {
                    if (patientVisits.isEmpty()) {
                        Text(stringResource(R.string.no_visits_yet))
                    } else {
                        for (visit in patientVisits) {
                            Column(modifier = Modifier.fillMaxWidth().clickable { onStartVisit(visit.optString("id")) }) {
                                Text("• ${visit.optString("openedAt").take(10)} — ${visit.optString("cc")}")
                                val followUp = visit.optJSONObject("plan")?.optString("followUpDate") ?: ""
                                if (followUp.isNotEmpty()) {
                                    Text("${stringResource(R.string.follow_up)} $followUp")
                                }
                            }
                        }
                    }
                }
                else -> {
                    val patientAttachments = (0 until attachments.length()).map { attachments.getJSONObject(it) }
                        .filter { it.optString("patientId") == selected.optString("id") }
                    for (attachment in patientAttachments) {
                        Row(verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
                            val thumbKey = attachment.optString("storageKey").ifEmpty { attachment.optString("id") }
                            val thumb = thumbnails[thumbKey]
                            if (attachment.optString("kind") == "photo" && thumb != null) {
                                Image(
                                    bitmap = thumb,
                                    contentDescription = attachment.optString("caption"),
                                    modifier = Modifier.size(48.dp).clickable { previewImage = thumb },
                                )
                            }
                            Text(
                                "• ${attachment.optString("caption")} · ${attachment.optString("kind")} · ${attachment.optInt("bytes")} bytes",
                                modifier = Modifier.weight(1f),
                            )
                            if (attachment.optString("kind") == "photo") {
                                TextButton(onClick = {
                                    viewerScope.launch {
                                        val dataUrl = withContext(Dispatchers.IO) {
                                            engine.loadPhoto(thumbKey).getOrElse { "" }
                                        }
                                        val encoded = dataUrl.substringAfter(",", "")
                                        if (encoded.isNotEmpty()) {
                                            val bytes = withContext(Dispatchers.IO) {
                                                Base64.decode(encoded, Base64.DEFAULT)
                                            }
                                            val bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
                                            if (bitmap != null) previewImage = bitmap.asImageBitmap()
                                        }
                                    }
                                }) { Text(stringResource(R.string.view)) }
                            }
                            TextButton(onClick = {
                                val key = attachment.optString("storageKey")
                                if (key.isNotEmpty()) {
                                    engine.deletePhoto(key)
                                }
                                engine.deletePhoto(attachment.optString("id"))
                                thumbnails.remove(thumbKey)
                                val removeAction = JSONObject()
                                    .put("type", "attachment.remove")
                                    .put("attachmentId", attachment.optString("id"))
                                engine.applyClinicAction(removeAction).fold(
                                    onSuccess = { value ->
                                        value.optJSONObject("document")?.let { onSave(it) }
                                    },
                                    onFailure = { onStatus("⚠ ${it.message}") },
                                )
                            }) { Text(stringResource(R.string.delete)) }
                        }
                    }
                    PrimaryButton(onClick = { attachLauncher.launch("*/*") }) { Text(stringResource(R.string.attach_file)) }
                }
            }
            }
        }
        if (showEdit) {
            val editPatient = selectedPatient()
            if (editPatient != null) {
                Dialog(onDismissRequest = { showEdit = false }) {
                    Surface(shape = MaterialTheme.shapes.medium) {
                        Column(
                            modifier = Modifier.padding(20.dp).verticalScroll(rememberScrollState()),
                            verticalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            Text(stringResource(R.string.edit), style = MaterialTheme.typography.titleMedium)
                            Field(editName, { editName = it }, stringResource(R.string.patient_name))
                            Selector(speciesLabels, editSpeciesIndex, { editSpeciesIndex = it }, stringResource(R.string.species))
                            Field(editBreed, { editBreed = it }, stringResource(R.string.breed))
                            Selector(sexLabels, editSexIndex, { editSexIndex = it }, stringResource(R.string.sex))
                            Field(editBirthDate, { editBirthDate = it }, stringResource(R.string.birth_date_optional))
                            Field(editWeight, { editWeight = it }, stringResource(R.string.weight_kg))
                            Field(editMicrochip, { editMicrochip = it }, stringResource(R.string.microchip))
                            Field(editAllergies, { editAllergies = it }, stringResource(R.string.allergies))
                            Field(editAlerts, { editAlerts = it }, stringResource(R.string.medical_alerts))
                            PrimaryButton(onClick = {
                                val patch = JSONObject()
                                    .put("name", editName.trim())
                                    .put("species", species[editSpeciesIndex])
                                    .put("breed", editBreed.trim())
                                    .put("sex", sexes[editSexIndex])
                                    .put("birthDate", editBirthDate.trim())
                                    .put("weightKg", editWeight.trim())
                                    .put("microchip", editMicrochip.trim())
                                    .put("allergies", splitListField(editAllergies))
                                    .put("medicalAlerts", splitListField(editAlerts))
                                val action = JSONObject()
                                    .put("type", "patient.update")
                                    .put("patientId", editPatient.optString("id"))
                                    .put("patch", patch)
                                engine.applyClinicAction(action).fold(
                                    onSuccess = { value ->
                                        value.optJSONObject("document")?.let { onSave(it) }
                                        showEdit = false
                                        onStatus("Patient updated.")
                                    },
                                    onFailure = { onStatus("⚠ ${it.message}") },
                                )
                            }) { Text(stringResource(R.string.save)) }
                            TextButton(onClick = { showEdit = false }) { Text(stringResource(R.string.cancel)) }
                        }
                    }
                }
            }
        }
        SectionCard(stringResource(R.string.register_patient)) {
        Field(name, { name = it }, stringResource(R.string.patient_name))
        Selector(speciesLabels, speciesIndex, { speciesIndex = it }, stringResource(R.string.species))
        Field(breed, { breed = it }, stringResource(R.string.breed))
        Selector(sexLabels, sexIndex, { sexIndex = it }, stringResource(R.string.sex))
        Field(birthDate, { birthDate = it }, stringResource(R.string.birth_date_optional))
        Field(regWeight, { regWeight = it }, stringResource(R.string.weight_kg))
        Field(regMicrochip, { regMicrochip = it }, stringResource(R.string.microchip))
        Field(regAllergies, { regAllergies = it }, stringResource(R.string.allergies))
        Field(regAlerts, { regAlerts = it }, stringResource(R.string.medical_alerts))
        Field(ownerName, { ownerName = it }, stringResource(R.string.owner_name))
        Field(ownerPhone, { ownerPhone = it }, stringResource(R.string.owner_phone))
        PrimaryButton(onClick = {
            if (name.isBlank() || ownerName.isBlank() || ownerPhone.isBlank()) {
                onStatus("⚠ Patient name, owner name and owner phone are required.")
                return@PrimaryButton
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
                        .put("weightKg", regWeight.trim())
                        .put("microchip", regMicrochip.trim())
                        .put("allergies", splitListField(regAllergies))
                        .put("medicalAlerts", splitListField(regAlerts)),
                )
                .put("year", year)
            engine.applyClinicAction(action).fold(
                onSuccess = { value ->
                    val newDoc = value.optJSONObject("document")
                    val mrn = value.optJSONObject("result")?.optString("mrn") ?: ""
                    if (newDoc != null) {
                        onSave(newDoc)
                        // Web register dialog closes on success; clear
                        // the inline form so the next patient starts blank.
                        name = ""; breed = ""; birthDate = ""
                        regWeight = ""; regMicrochip = ""; regAllergies = ""; regAlerts = ""
                        ownerName = ""; ownerPhone = ""
                        speciesIndex = 0; sexIndex = 0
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
        val bitmap = previewImage
        if (bitmap != null) {
            Dialog(onDismissRequest = { previewImage = null }) {
                Image(bitmap = bitmap, contentDescription = "Photo")
            }
        }
    }
}

