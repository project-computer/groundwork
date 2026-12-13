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
                    modifier = Modifier.fillMaxWidth().clickable { selectedPatientId = patient.optString("id") }.background(MaterialTheme.colorScheme.surface, MaterialTheme.shapes.medium).border(BorderStroke(1.dp, MaterialTheme.colorScheme.outline), MaterialTheme.shapes.medium).padding(12.dp),
                )
            }
        }
        val selected = selectedPatient()
        if (selected != null) { SectionCard("Patient profile") {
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
                        if (attachment.optString("kind") == "photo") {
                            TextButton(onClick = {
                                val key = attachment.optString("storageKey").ifEmpty { attachment.optString("id") }
                                viewerScope.launch {
                                    val dataUrl = withContext(Dispatchers.IO) {
                                        engine.loadPhoto(key).getOrElse { "" }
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
                            }) { Text("View") }
                        }
                        TextButton(onClick = {
                            val key = attachment.optString("storageKey")
                            if (key.isNotEmpty()) {
                                engine.deletePhoto(key)
                            }
                            engine.deletePhoto(attachment.optString("id"))
                            val removeAction = JSONObject()
                                .put("type", "attachment.remove")
                                .put("attachmentId", attachment.optString("id"))
                            engine.applyClinicAction(removeAction).fold(
                                onSuccess = { value ->
                                    value.optJSONObject("document")?.let { onSave(it) }
                                },
                                onFailure = { onStatus("⚠ ${it.message}") },
                            )
                            onSave(doc)
                        }) { Text("Delete") }
                    }
                }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                PrimaryButton(onClick = { attachLauncher.launch("*/*") }) { Text("Attach file") }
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
            }
        }
        SectionCard("Register a patient") {
        Field(name, { name = it }, "Patient name")
        Selector(species, speciesIndex, { speciesIndex = it }, "Species")
        Field(breed, { breed = it }, "Breed")
        Selector(sexes, sexIndex, { sexIndex = it }, "Sex")
        Field(birthDate, { birthDate = it }, "Birth date (YYYY-MM-DD, optional)")
        Field(ownerName, { ownerName = it }, "Owner name")
        Field(ownerPhone, { ownerPhone = it }, "Owner phone")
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
        val bitmap = previewImage
        if (bitmap != null) {
            Dialog(onDismissRequest = { previewImage = null }) {
                Image(bitmap = bitmap, contentDescription = "Photo")
            }
        }
    }
}

