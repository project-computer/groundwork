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

private enum class Screen { Patients, Appointments, Visits, Pharmacy, Settings }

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

    // Background core updates (sync pulls/restores by the engine) reload state.
    androidx.compose.runtime.LaunchedEffect(engine) {
        engine.onExternalChange = {
            clinic = engine.loadClinic().getOrNull()
            pharmacy = engine.loadPharmacy().getOrNull()
        }
    }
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

    // Actions save in the core; these only adopt the returned document
    // into Compose state (plus a reload of the sibling document).
    fun adoptClinic(doc: JSONObject) {
        clinic = doc
        pharmacy = engine.loadPharmacy().getOrNull() ?: pharmacy
        loadFailed = false
        status = "Saved."
    }

    fun adoptPharmacy(doc: JSONObject) {
        pharmacy = doc
        clinic = engine.loadClinic().getOrNull() ?: clinic
        loadFailed = false
        status = "Saved."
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
                    val clinicAction = JSONObject()
                        .put("type", "clinic.create")
                        .put("id", newId())
                        .put("name", name.trim())
                        .put("timezone", tz)
                    val pharmacyAction = JSONObject()
                        .put("type", "pharmacy.create")
                        .put("id", newId())
                        .put("name", pharmacyName.trim().ifEmpty { "${name.trim()} Pharmacy" })
                        .put("timezone", tz)
                    engine.applyClinicAction(clinicAction).fold(
                        onSuccess = { clinicValue ->
                            clinicValue.optJSONObject("document")?.let { clinic = it }
                            engine.applyPharmacyAction(pharmacyAction).fold(
                                onSuccess = { pharmacyValue ->
                                    pharmacyValue.optJSONObject("document")?.let { pharmacy = it }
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
                Screen.Patients -> PatientsScreen(engine, currentClinic, ::adoptClinic, { status = it }) { visitId ->
                    pendingVisitId = visitId
                    screen = Screen.Visits
                }
                Screen.Appointments -> AppointmentsScreen(engine, currentClinic, ::adoptClinic, { status = it }) { visitId ->
                    pendingVisitId = visitId
                    screen = Screen.Visits
                }
                Screen.Visits -> VisitsScreen(engine, currentClinic, ::adoptClinic, { status = it }, pendingVisitId) { pendingVisitId = null }
                Screen.Pharmacy -> PharmacyScreen(engine, currentPharmacy, ::adoptPharmacy) { status = it }
                Screen.Settings -> SettingsScreen(
                    engine = engine,
                    clinic = currentClinic,
                    pharmacy = currentPharmacy,
                    onAdoptClinic = ::adoptClinic,
                    onAdoptPharmacy = ::adoptPharmacy,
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

