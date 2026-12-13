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
fun AppointmentsScreen(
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
                Column(modifier = Modifier.background(MaterialTheme.colorScheme.surface, MaterialTheme.shapes.medium).border(BorderStroke(1.dp, MaterialTheme.colorScheme.outline), MaterialTheme.shapes.medium).padding(12.dp)) {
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
        SectionCard("Book appointment") {
        Field(patientQuery, { patientQuery = it }, "Patient MRN or name")
        Field(whenText, { whenText = it }, "Date/time (YYYY-MM-DD HH:MM, UTC)")
        Field(durationText, { durationText = it }, "Duration (minutes)")
        Field(vetName, { vetName = it }, "Veterinarian name")
        Field(reason, { reason = it }, "Reason")
        if (clashWarning.isNotEmpty()) Text(clashWarning)
        PrimaryButton(onClick = {
            val patient = findPatient(doc, patientQuery)
            if (patient == null) {
                onStatus("⚠ No patient matches that MRN or name.")
                return@PrimaryButton
            }
            val startsAt = parseFormTime(whenText).getOrElse {
                onStatus("⚠ ${it.message}")
                return@PrimaryButton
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
        }
        SectionCard("Walk-in") {
        Field(walkPatient, { walkPatient = it }, "Patient MRN or name")
        Field(walkReason, { walkReason = it }, "Reason")
        PrimaryButton(onClick = {
            val patient = findPatient(doc, walkPatient)
            if (patient == null) {
                onStatus("⚠ No patient matches that MRN or name.")
                return@PrimaryButton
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
        }
        Text(
            "Lifecycle: booked → checked_in → in_consult → completed (cancelled/no_show exits).",
            style = MaterialTheme.typography.bodySmall,
        )
    }
}

