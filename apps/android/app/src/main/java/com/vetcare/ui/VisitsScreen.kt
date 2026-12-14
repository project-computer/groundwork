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
fun VisitsScreen(
    engine: Engine,
    doc: JSONObject,
    onSave: (JSONObject) -> Unit,
    onStatus: (String) -> Unit,
    initialVisitId: String?,
    onConsumedVisit: () -> Unit,
) {
    var patientQuery by remember { mutableStateOf("") }
    var currentVisitId by remember { mutableStateOf<String?>(null) }
    var showReview by remember { mutableStateOf(false) }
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
    var rxFrequency by remember { mutableStateOf("") }
    var rxDuration by remember { mutableStateOf("") }
    var followUpDate by remember { mutableStateOf("") }
    val context = LocalContext.current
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
        followUpDate = visit.optJSONObject("plan")?.optString("followUpDate") ?: ""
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
            Column(modifier = Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surface, MaterialTheme.shapes.medium).border(BorderStroke(1.dp, MaterialTheme.colorScheme.outline), MaterialTheme.shapes.medium).padding(12.dp)) {
                Text(
                    "${patientLabel(doc, visit.optString("patientId"))} · ${visit.optString("openedAt")} — ${visit.optString("cc")}",
                )
                TextButton(onClick = { openVisit(visit) }) {
                    Text(stringResource(R.string.open_encounter))
                }
            }
        }
        Field(patientQuery, { patientQuery = it }, stringResource(R.string.patient_mrn_or_name))
        PrimaryButton(onClick = {
            val patient = findPatient(doc, patientQuery)
            if (patient == null) {
                onStatus("⚠ No patient matches that MRN or name.")
                return@PrimaryButton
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
        SectionCard(stringResource(R.string.encounter)) {
        Field(cc, { cc = it }, stringResource(R.string.cc_label), singleLine = false, minLines = 2)
        Field(hx, { hx = it }, stringResource(R.string.hx_label), singleLine = false, minLines = 2)
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            Field(peWeight, { peWeight = it }, stringResource(R.string.weight_kg), modifier = Modifier.weight(1f))
            Field(peTemp, { peTemp = it }, stringResource(R.string.temp_c), modifier = Modifier.weight(1f))
            Field(peHeartRate, { peHeartRate = it }, stringResource(R.string.heart_rate), modifier = Modifier.weight(1f))
            Field(peRespRate, { peRespRate = it }, stringResource(R.string.resp_rate), modifier = Modifier.weight(1f))
        }
        Field(peNotes, { peNotes = it }, stringResource(R.string.pe_notes), singleLine = false, minLines = 2)
        Field(assessmentNotes, { assessmentNotes = it }, stringResource(R.string.assessment_notes), singleLine = false, minLines = 2)
        for (diagnosis in diagnoses) {
            Text("• ${diagnosis.optString("text")} (${diagnosis.optString("status")})")
        }
        Field(diagText, { diagText = it }, stringResource(R.string.diagnosis_text))
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
            Text(stringResource(R.string.confirmed))
            androidx.compose.material3.Switch(checked = diagConfirmed, onCheckedChange = { diagConfirmed = it })
            PrimaryButton(onClick = {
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
        Field(txText, { txText = it }, stringResource(R.string.treatment_performed))
        PrimaryButton(onClick = {
            if (txText.isNotBlank()) {
                treatments.add(JSONObject().put("id", newId()).put("description", txText.trim()))
                txText = ""
            }
        }) { Text(stringResource(R.string.add_treatment)) }
        for (prescription in prescriptions) {
            Text("• ${prescription.optString("medication")} ${prescription.optString("dose")} ${prescription.optString("route")} ${prescription.optString("frequency")} ${prescription.optString("duration")}")
        }
        Field(rxMed, { rxMed = it }, stringResource(R.string.medication))
        Field(rxDose, { rxDose = it }, stringResource(R.string.dose))
        Field(rxRoute, { rxRoute = it }, stringResource(R.string.route))
        Field(rxFrequency, { rxFrequency = it }, stringResource(R.string.frequency))
        Field(rxDuration, { rxDuration = it }, stringResource(R.string.duration))
        PrimaryButton(onClick = {
            if (rxMed.isNotBlank()) {
                prescriptions.add(
                    JSONObject()
                        .put("id", newId())
                        .put("medication", rxMed.trim())
                        .put("dose", rxDose.trim())
                        .put("route", rxRoute.trim())
                        .put("frequency", rxFrequency.trim())
                        .put("duration", rxDuration.trim()),
                )
                rxMed = ""; rxDose = ""; rxRoute = ""; rxFrequency = ""; rxDuration = ""
            }
        }) { Text(stringResource(R.string.add_prescription)) }
        Field(plan, { plan = it }, stringResource(R.string.plan), singleLine = false, minLines = 2)
        Field(followUpDate, { followUpDate = it }, stringResource(R.string.follow_up_date_optional))
        PrimaryButton(onClick = {
            val visitId = currentVisitId
            if (visitId == null) {
                onStatus("⚠ Start or open a visit first.")
                return@PrimaryButton
            }
            val diagArray = JSONArray()
            for (diagnosis in diagnoses) diagArray.put(diagnosis)
            val txArray = JSONArray()
            for (treatment in treatments) txArray.put(treatment)
            val rxArray = JSONArray()
            for (prescription in prescriptions) rxArray.put(prescription)
            val patch = JSONObject()
                .put("cc", cc)
                .put("hx", hx)
                .put(
                    "pe",
                    JSONObject()
                        .put("weightKg", peWeight).put("tempC", peTemp)
                        .put("heartRate", peHeartRate).put("respRate", peRespRate)
                        .put("notes", peNotes),
                )
                .put(
                    "assessment",
                    JSONObject().put("notes", assessmentNotes).put("diagnoses", diagArray),
                )
                .put("tx", JSONObject().put("items", txArray))
                .put("rx", JSONObject().put("items", rxArray))
                .put("plan", JSONObject().put("text", plan).apply {
                    if (followUpDate.isNotBlank()) put("followUpDate", followUpDate.trim())
                })
            val action = JSONObject()
                .put("type", "visit.update")
                .put("visitId", visitId)
                .put("patch", patch)
            engine.applyClinicAction(action).fold(
                onSuccess = { value ->
                    value.optJSONObject("document")?.let { onSave(it) }
                    onStatus("Encounter saved.")
                },
                onFailure = { onStatus("⚠ ${it.message}") },
            )
        }) {
            Text(stringResource(R.string.save_encounter))
        }
        Button(
            onClick = {
                if (currentVisitId == null) {
                    onStatus("⚠ Start or open a visit first.")
                    return@Button
                }
                showReview = true
            },
            shape = MaterialTheme.shapes.small,
            colors = androidx.compose.material3.ButtonDefaults.buttonColors(
                containerColor = MaterialTheme.colorScheme.surface,
                contentColor = MaterialTheme.colorScheme.onSurface,
            ),
            border = androidx.compose.foundation.BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
        ) { Text(stringResource(R.string.review_summary)) }
        }
        if (showReview) {
            val currentVisit = (0 until visits.length()).map { visits.getJSONObject(it) }
                .firstOrNull { it.optString("id") == currentVisitId }
            val patientsArray = arrayOf(doc, "patients")
            val patient = (0 until patientsArray.length()).map { patientsArray.getJSONObject(it) }
                .firstOrNull { it.optString("id") == currentVisit?.optString("patientId") }
            val followUpLabel = stringResource(R.string.follow_up)
            val summary = buildString {
                append("${patient?.optString("name") ?: ""} · ${patient?.optString("mrn") ?: ""} · ${patient?.optString("species") ?: ""}")
                append("\n${currentVisit?.optString("openedAt") ?: ""}")
                append("\n\nCC: $cc")
                append("\nHx: $hx")
                val vitals = listOf(
                    if (peWeight.isNotBlank()) "Wt $peWeight kg" else "",
                    if (peTemp.isNotBlank()) "Temp $peTemp °C" else "",
                    if (peHeartRate.isNotBlank()) "HR $peHeartRate" else "",
                    if (peRespRate.isNotBlank()) "RR $peRespRate" else "",
                ).filter { it.isNotEmpty() }.joinToString(" · ")
                if (vitals.isNotEmpty()) append("\nPE vitals: $vitals")
                if (peNotes.isNotBlank()) append("\nPE notes: $peNotes")
                if (assessmentNotes.isNotBlank()) append("\nAssessment: $assessmentNotes")
                for (diagnosis in diagnoses) append("\nDiagnosis (${diagnosis.optString("status")}): ${diagnosis.optString("text")}")
                for (treatment in treatments) append("\nTX: ${treatment.optString("description")}")
                for (prescription in prescriptions) append("\nRX: ${prescription.optString("medication")} ${prescription.optString("dose")} ${prescription.optString("route")} ${prescription.optString("frequency")} ${prescription.optString("duration")}")
                if (plan.isNotBlank()) append("\nPlan: $plan")
                if (followUpDate.isNotBlank()) append("\n${followUpLabel}: $followUpDate")
            }
            Dialog(onDismissRequest = { showReview = false }) {
                Surface(shape = MaterialTheme.shapes.medium) {
                    Column(modifier = Modifier.padding(20.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        Text(stringResource(R.string.visit_summary), style = MaterialTheme.typography.headlineSmall)
                        Text(summary)
                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            PrimaryButton(onClick = {
                                val shareIntent = android.content.Intent(android.content.Intent.ACTION_SEND).apply {
                                    type = "text/plain"
                                    putExtra(android.content.Intent.EXTRA_SUBJECT, "${patient?.optString("name") ?: ""} · ${currentVisit?.optString("openedAt") ?: ""}")
                                    putExtra(android.content.Intent.EXTRA_TEXT, summary)
                                }
                                context.startActivity(
                                    android.content.Intent.createChooser(shareIntent, null)
                                )
                            }) { Text(stringResource(R.string.share_summary)) }
                            TextButton(onClick = { showReview = false }) { Text(stringResource(R.string.close)) }
                        }
                    }
                }
            }
        }
    }
}

