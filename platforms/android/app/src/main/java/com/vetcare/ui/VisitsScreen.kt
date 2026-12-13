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
            Column(modifier = Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surface, MaterialTheme.shapes.medium).border(BorderStroke(1.dp, MaterialTheme.colorScheme.outline), MaterialTheme.shapes.medium).padding(12.dp)) {
                Text(
                    "${patientLabel(doc, visit.optString("patientId"))} · ${visit.optString("openedAt")} — ${visit.optString("cc")}",
                )
                TextButton(onClick = { openVisit(visit) }) {
                    Text("Open encounter")
                }
            }
        }
        Field(patientQuery, { patientQuery = it }, "Patient MRN or name")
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
        SectionCard("Encounter — CC · Hx · PE · Assessment · TX · RX · Plan") {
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
        Field(txText, { txText = it }, "Treatment performed (TX)")
        PrimaryButton(onClick = {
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
        PrimaryButton(onClick = {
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
                .put("plan", JSONObject().put("text", plan))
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
        }
    }
}

