package com.vetcare.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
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
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CalendarMonth
import androidx.compose.material.icons.filled.Healing
import androidx.compose.material.icons.filled.Medication
import androidx.compose.material.icons.filled.Menu
import androidx.compose.material.icons.filled.Pets
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material3.DrawerValue
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ModalNavigationDrawer
import androidx.compose.material3.rememberDrawerState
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
import androidx.compose.ui.graphics.vector.ImageVector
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

private enum class Screen { Patients, Appointments, Visits, Pharmacy, Settings }

private data class NavEntry(val target: Screen, val icon: ImageVector, val label: String)

/**
 * Web sidebar look (shared by the wide-screen sidebar and the phone
 * drawer, mirroring the web app's responsive collapse): paw logo +
 * "VetCare / Clinic workspace", left-aligned nav rows with an accent
 * selection pill, clinic footer, hairline right border.
 */
@Composable
private fun VetCareSidebar(
    items: List<NavEntry>,
    selected: Screen,
    clinicName: String,
    onSelect: (Screen) -> Unit,
    modifier: Modifier = Modifier,
) {
    Row(modifier = modifier) {
        Column(
            modifier = Modifier.weight(1f).fillMaxHeight()
                .background(MaterialTheme.colorScheme.surface)
                .padding(horizontal = 12.dp, vertical = 16.dp),
            verticalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                modifier = Modifier.padding(horizontal = 8.dp),
            ) {
                Box(
                    Modifier.size(36.dp)
                        .background(MaterialTheme.colorScheme.primary, RoundedCornerShape(9.dp)),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        Icons.Filled.Pets,
                        contentDescription = null,
                        tint = MaterialTheme.colorScheme.onPrimary,
                        modifier = Modifier.size(20.dp),
                    )
                }
                Spacer(Modifier.width(10.dp))
                Column {
                    Text(
                        "VetCare",
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.Bold,
                        color = MaterialTheme.colorScheme.onSurface,
                    )
                    Text(
                        stringResource(R.string.clinic_workspace),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
            Spacer(Modifier.height(20.dp))
            for (item in items) {
                val isSelected = item.target == selected
                Row(
                    modifier = Modifier.fillMaxWidth()
                        .background(
                            if (isSelected) MaterialTheme.colorScheme.primaryContainer else Color.Transparent,
                            RoundedCornerShape(8.dp),
                        )
                        .clickable { onSelect(item.target) }
                        .padding(horizontal = 12.dp, vertical = 11.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Icon(
                        item.icon,
                        contentDescription = item.label,
                        tint = if (isSelected) MaterialTheme.colorScheme.onPrimaryContainer
                        else MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.size(20.dp),
                    )
                    Spacer(Modifier.width(12.dp))
                    Text(
                        item.label,
                        fontWeight = if (isSelected) FontWeight.SemiBold else FontWeight.Normal,
                        color = if (isSelected) MaterialTheme.colorScheme.onPrimaryContainer
                        else MaterialTheme.colorScheme.onSurface,
                    )
                }
            }
            Spacer(Modifier.weight(1f))
            Row(
                verticalAlignment = Alignment.CenterVertically,
                modifier = Modifier.padding(horizontal = 8.dp),
            ) {
                val initials = clinicName.split(" ").filter { it.isNotEmpty() }.take(2)
                    .joinToString("") { it.first().uppercase() }.ifEmpty { "V" }
                Box(
                    Modifier.size(36.dp)
                        .background(MaterialTheme.colorScheme.primaryContainer, RoundedCornerShape(18.dp)),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        initials,
                        style = MaterialTheme.typography.labelMedium,
                        fontWeight = FontWeight.Bold,
                        color = MaterialTheme.colorScheme.onPrimaryContainer,
                    )
                }
                Spacer(Modifier.width(10.dp))
                Column {
                    Text(
                        clinicName.ifEmpty { "VetCare" },
                        style = MaterialTheme.typography.labelLarge,
                        fontWeight = FontWeight.SemiBold,
                        color = MaterialTheme.colorScheme.onSurface,
                        maxLines = 1,
                    )
                    Text(
                        stringResource(R.string.local_first_stays),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
        }
        Box(
            Modifier.width(1.dp).fillMaxHeight()
                .background(MaterialTheme.colorScheme.outline)
        )
    }
}

/** Onboarding field (web look): centered muted label above a full-width input. */
@Composable
private fun CenteredField(value: String, onValueChange: (String) -> Unit, label: String) {
    Column(
        modifier = Modifier.fillMaxWidth(),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(
            label,
            style = MaterialTheme.typography.labelMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(bottom = 4.dp),
        )
        OutlinedTextField(
            value = value,
            onValueChange = onValueChange,
            modifier = Modifier.fillMaxWidth(),
            shape = MaterialTheme.shapes.small,
        )
    }
}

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
        Surface(modifier = Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
            Column(
                modifier = Modifier.fillMaxSize().padding(24.dp).verticalScroll(rememberScrollState()),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Spacer(Modifier.height(40.dp))
                Box(
                    Modifier.size(48.dp)
                        .background(MaterialTheme.colorScheme.primary, RoundedCornerShape(12.dp)),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        Icons.Filled.Pets,
                        contentDescription = null,
                        tint = MaterialTheme.colorScheme.onPrimary,
                        modifier = Modifier.size(26.dp),
                    )
                }
                Spacer(Modifier.height(16.dp))
                Text(
                    stringResource(R.string.welcome_title),
                    style = MaterialTheme.typography.titleLarge,
                    fontWeight = FontWeight.Bold,
                    textAlign = TextAlign.Center,
                )
                Spacer(Modifier.height(8.dp))
                Text(
                    stringResource(R.string.welcome_body),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    textAlign = TextAlign.Center,
                )
                Spacer(Modifier.height(24.dp))
                Column(
                    modifier = Modifier.fillMaxWidth().widthIn(max = 420.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                CenteredField(name, { name = it }, stringResource(R.string.clinic_name))
                CenteredField(timezone, { timezone = it }, stringResource(R.string.timezone))
                CenteredField(pharmacyName, { pharmacyName = it }, stringResource(R.string.pharmacy_name_optional))
                if (status.isNotEmpty()) {
                    Text(status, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth())
                }
                PrimaryButton(modifier = Modifier.fillMaxWidth(), onClick = {
                    if (loadFailed) {
                        status = "⚠ Records failed to load — restart the app instead of overwriting them."
                        return@PrimaryButton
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
                    Text(stringResource(R.string.create_clinic))
                }
                }
                Spacer(Modifier.height(16.dp))
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    for (chip in listOf(R.string.works_offline, R.string.data_stays_on_computer, R.string.english_thai)) {
                        Box(
                            modifier = Modifier
                                .background(MaterialTheme.colorScheme.surface, RoundedCornerShape(50))
                                .border(BorderStroke(1.dp, MaterialTheme.colorScheme.outline), RoundedCornerShape(50))
                                .padding(horizontal = 10.dp, vertical = 4.dp),
                        ) {
                            Text(
                                stringResource(chip),
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                    }
                }
            }
        }
        return
    }

    val currentClinic = clinicDoc
    val currentPharmacy = pharmacy ?: JSONObject()
    val clinicName = currentClinic?.optJSONObject("clinic")?.optString("name") ?: ""
    val navItems = listOf(
        NavEntry(Screen.Patients, Icons.Filled.Pets, stringResource(R.string.nav_patients)),
        NavEntry(Screen.Appointments, Icons.Filled.CalendarMonth, stringResource(R.string.nav_appointments)),
        NavEntry(Screen.Visits, Icons.Filled.Healing, stringResource(R.string.nav_visits)),
        NavEntry(Screen.Pharmacy, Icons.Filled.Medication, stringResource(R.string.nav_pharmacy)),
        NavEntry(Screen.Settings, Icons.Filled.Settings, stringResource(R.string.nav_settings)),
    )

    val content: @Composable () -> Unit = {
        Surface(
            modifier = Modifier.fillMaxSize(),
            color = MaterialTheme.colorScheme.background,
        ) {
            Column(modifier = Modifier.padding(16.dp)) {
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

    // Responsive shell mirroring the web app: a fixed sidebar on wide
    // screens, a hamburger drawer over full-width content on phones
    // (the web app collapses its sidebar the same way).
    val drawerState = rememberDrawerState(DrawerValue.Closed)
    val shellScope = rememberCoroutineScope()
    BoxWithConstraints(
        modifier = Modifier.fillMaxSize().statusBarsPadding(),
    ) {
        if (maxWidth < 600.dp) {
            ModalNavigationDrawer(
                drawerState = drawerState,
                drawerContent = {
                    VetCareSidebar(
                        items = navItems,
                        selected = screen,
                        clinicName = clinicName,
                        onSelect = { target ->
                            screen = target
                            shellScope.launch { drawerState.close() }
                        },
                        modifier = Modifier.width(280.dp),
                    )
                },
            ) {
                Column(modifier = Modifier.fillMaxSize()) {
                    Row(
                        modifier = Modifier.fillMaxWidth()
                            .background(MaterialTheme.colorScheme.surface)
                            .padding(horizontal = 8.dp, vertical = 4.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        IconButton(onClick = { shellScope.launch { drawerState.open() } }) {
                            Icon(
                                Icons.Filled.Menu,
                                contentDescription = null,
                                tint = MaterialTheme.colorScheme.onSurface,
                            )
                        }
                        Box(
                            Modifier.size(28.dp)
                                .background(MaterialTheme.colorScheme.primary, RoundedCornerShape(7.dp)),
                            contentAlignment = Alignment.Center,
                        ) {
                            Icon(
                                Icons.Filled.Pets,
                                contentDescription = null,
                                tint = MaterialTheme.colorScheme.onPrimary,
                                modifier = Modifier.size(16.dp),
                            )
                        }
                        Spacer(Modifier.width(10.dp))
                        Text(
                            clinicName.ifEmpty { "VetCare" },
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.Bold,
                            color = MaterialTheme.colorScheme.onSurface,
                            maxLines = 1,
                        )
                    }
                    Box(
                        Modifier.fillMaxWidth().height(1.dp)
                            .background(MaterialTheme.colorScheme.outline)
                    )
                    Box(Modifier.weight(1f).fillMaxWidth()) { content() }
                }
            }
        } else {
            Row(modifier = Modifier.fillMaxSize()) {
                VetCareSidebar(
                    items = navItems,
                    selected = screen,
                    clinicName = clinicName,
                    onSelect = { screen = it },
                    modifier = Modifier.width(232.dp),
                )
                Box(Modifier.weight(1f).fillMaxHeight()) { content() }
            }
        }
    }
}
