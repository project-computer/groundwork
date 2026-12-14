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
import androidx.compose.foundation.shape.RoundedCornerShape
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
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.style.TextAlign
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

/** One segment of the Calendar/Day toggle (web segmented style). */
@Composable
private fun SegmentOption(label: String, selected: Boolean, onClick: () -> Unit) {
    Box(
        modifier = Modifier
            .background(
                if (selected) MaterialTheme.colorScheme.surface else Color.Transparent,
                RoundedCornerShape(6.dp),
            )
            .clickable(onClick = onClick)
            .padding(horizontal = 14.dp, vertical = 6.dp),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            label,
            fontWeight = if (selected) FontWeight.Bold else FontWeight.Normal,
            maxLines = 1,
        )
    }
}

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
    val clinicToday = java.time.LocalDate.now(java.time.ZoneOffset.ofHours(7))
    var dayOffset by remember { mutableStateOf(0L) }
    var monthCursor by remember { mutableStateOf(java.time.YearMonth.from(clinicToday)) }
    var showCalendar by remember { mutableStateOf(true) }
    val selectedDate = clinicToday.plusDays(dayOffset)
    val selectedDay = selectedDate.toString()
    // Keep the calendar on the selected day's month when paging days.
    androidx.compose.runtime.LaunchedEffect(selectedDay) {
        monthCursor = java.time.YearMonth.from(selectedDate)
    }
    // Editing the slot after a clash warning re-arms it: the
    // acknowledgement only ever applies to the exact slot that clashed.
    androidx.compose.runtime.LaunchedEffect(patientQuery, whenText, vetName, durationText) {
        if (clashAcked) {
            clashAcked = false
            clashWarning = ""
        }
    }
    val appointmentsByDay = appointments.groupBy { clinicDayOf(it.optString("startsAt")) }
    val dayAppointments = appointmentsByDay[selectedDay] ?: emptyList()
    val waiting = dayAppointments.count { it.optString("status") == "checked_in" }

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
        Text("${stringResource(R.string.waiting_queue)}: $waiting · $selectedDay")
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            TextButton(onClick = { dayOffset -= 1 }) { Text("◀ ${stringResource(R.string.prev)}") }
            Text(
                selectedDay,
                style = MaterialTheme.typography.titleMedium,
                textAlign = TextAlign.Center,
                modifier = Modifier.weight(1f),
            )
            TextButton(onClick = { dayOffset += 1 }) { Text("${stringResource(R.string.next)} ▶") }
        }
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            // Segmented Calendar/Day toggle (web segmented style) + Today.
            Row(
                modifier = Modifier
                    .background(MaterialTheme.colorScheme.surfaceVariant, RoundedCornerShape(8.dp))
                    .border(BorderStroke(1.dp, MaterialTheme.colorScheme.outline), RoundedCornerShape(8.dp))
                    .padding(2.dp),
            ) {
                SegmentOption(stringResource(R.string.calendar), showCalendar) { showCalendar = true }
                SegmentOption(stringResource(R.string.day), !showCalendar) { showCalendar = false }
            }
            Spacer(Modifier.weight(1f))
            TextButton(onClick = { dayOffset = 0 }) { Text(stringResource(R.string.today)) }
        }
        if (showCalendar) {
            // Month calendar (web parity): a Monday-start 6-week grid with
            // per-day counts; tapping a day opens it below and pre-fills
            // the booking form's date/time.
            Text(stringResource(R.string.appointments_per_day_hint), style = MaterialTheme.typography.bodySmall)
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                TextButton(onClick = { monthCursor = monthCursor.minusMonths(1) }) {
                    Text("◀ ${stringResource(R.string.prev)}")
                }
                Text(monthCursor.toString(), style = MaterialTheme.typography.titleMedium)
                TextButton(onClick = { monthCursor = monthCursor.plusMonths(1) }) {
                    Text("${stringResource(R.string.next)} ▶")
                }
            }
            Row(modifier = Modifier.fillMaxWidth()) {
                for (weekday in listOf(
                    R.string.weekday_mon, R.string.weekday_tue, R.string.weekday_wed,
                    R.string.weekday_thu, R.string.weekday_fri, R.string.weekday_sat, R.string.weekday_sun,
                )) {
                    Text(
                        stringResource(weekday),
                        modifier = Modifier.weight(1f),
                        style = MaterialTheme.typography.labelSmall,
                    )
                }
            }
            val grid = monthGridDates(monthCursor)
            for (week in 0 until 6) {
                Row(modifier = Modifier.fillMaxWidth()) {
                    for (day in grid.subList(week * 7, week * 7 + 7)) {
                        val count = appointmentsByDay[day.toString()]?.size ?: 0
                        val isSelected = day == selectedDate
                        val inMonth = java.time.YearMonth.from(day) == monthCursor
                        Column(
                            modifier = Modifier.weight(1f)
                                .background(
                                    if (isSelected) MaterialTheme.colorScheme.primaryContainer
                                    else MaterialTheme.colorScheme.surface,
                                    MaterialTheme.shapes.small,
                                )
                                .border(BorderStroke(1.dp, MaterialTheme.colorScheme.outline), MaterialTheme.shapes.small)
                                .clickable {
                                    dayOffset = java.time.temporal.ChronoUnit.DAYS.between(clinicToday, day)
                                    whenText = "$day 09:00"
                                    showCalendar = false
                                }
                                .padding(vertical = 6.dp),
                            horizontalAlignment = androidx.compose.ui.Alignment.CenterHorizontally,
                        ) {
                            Text(
                                day.dayOfMonth.toString(),
                                color = if (inMonth) MaterialTheme.colorScheme.onSurface
                                else MaterialTheme.colorScheme.outline,
                                fontWeight = if (day == clinicToday) FontWeight.Bold else FontWeight.Normal,
                            )
                            if (count > 0) {
                                Text(
                                    count.toString(),
                                    style = MaterialTheme.typography.labelSmall,
                                    color = MaterialTheme.colorScheme.primary,
                                )
                            }
                        }
                    }
                }
            }
        }
        LazyColumn(modifier = Modifier.weight(1f)) {
            itemsIndexed(dayAppointments) { _, appointment ->
                Column(modifier = Modifier.background(MaterialTheme.colorScheme.surface, MaterialTheme.shapes.medium).border(BorderStroke(1.dp, MaterialTheme.colorScheme.outline), MaterialTheme.shapes.medium).padding(12.dp)) {
                    Text(
                        "${appointment.optString("startsAt")} · ${patientLabel(doc, appointment.optString("patientId"))} · " +
                            "${appointment.optString("status")} · ${appointment.optString("vetName")} — ${appointment.optString("reason")}",
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        val status = appointment.optString("status")
                        val actions = when (status) {
                            "booked" -> listOf(
                                stringResource(R.string.check_in) to "checked_in",
                                stringResource(R.string.cancel) to "cancelled",
                                stringResource(R.string.no_show) to "no_show",
                            )
                            "checked_in" -> listOf(
                                stringResource(R.string.start_visit) to "in_consult",
                                stringResource(R.string.cancel) to "cancelled",
                                stringResource(R.string.no_show) to "no_show",
                            )
                            "in_consult" -> listOf(
                                stringResource(R.string.complete) to "completed",
                                stringResource(R.string.cancel) to "cancelled",
                            )
                            else -> emptyList()
                        }
                        for ((label, to) in actions) {
                            TextButton(onClick = { transition(appointment, to) }) { Text(label) }
                        }
                    }
                }
            }
        }
        SectionCard(stringResource(R.string.book_appointment)) {
        Field(patientQuery, { patientQuery = it }, stringResource(R.string.patient_mrn_or_name))
        Field(whenText, { whenText = it }, stringResource(R.string.datetime_utc))
        Field(durationText, { durationText = it }, stringResource(R.string.duration_minutes))
        Field(vetName, { vetName = it }, stringResource(R.string.vet_name))
        Field(reason, { reason = it }, stringResource(R.string.reason))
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
        SectionCard(stringResource(R.string.walk_in)) {
        Field(walkPatient, { walkPatient = it }, stringResource(R.string.patient_mrn_or_name))
        Field(walkReason, { walkReason = it }, stringResource(R.string.reason))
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
            stringResource(R.string.lifecycle_hint),
            style = MaterialTheme.typography.bodySmall,
        )
    }
}

