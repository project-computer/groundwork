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
import androidx.compose.material3.ButtonDefaults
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

fun newId(): String = UUID.randomUUID().toString()

fun nowIso(): String = Instant.now().toString()

fun arrayOf(doc: JSONObject, key: String): JSONArray =
    doc.optJSONArray(key) ?: JSONArray()

/** Form time → RFC 3339 UTC. Accepts offset date-times and `YYYY-MM-DD HH:MM` (UTC). */
fun parseFormTime(text: String): Result<String> {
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

fun bahtToMinor(text: String): Result<Long> {
    val value = text.trim().toDoubleOrNull()
        ?: return Result.failure(IllegalArgumentException("“$text” is not an amount"))
    return Result.success(Math.round(value * 100.0))
}

@Composable
fun Field(
    value: String,
    onValueChange: (String) -> Unit,
    label: String,
    modifier: Modifier = Modifier,
    singleLine: Boolean = true,
    minLines: Int = 1,
) {
    // Web Field pattern: small medium label above a 6dp input (the web
    // app's Label + Input), not a Material floating label.
    Column(modifier = modifier.fillMaxWidth()) {
        Text(
            label,
            style = MaterialTheme.typography.labelMedium,
            color = MaterialTheme.colorScheme.onSurface,
            modifier = Modifier.padding(bottom = 4.dp),
        )
        OutlinedTextField(
            value = value,
            onValueChange = onValueChange,
            modifier = Modifier.fillMaxWidth(),
            singleLine = singleLine,
            minLines = minLines,
            maxLines = if (singleLine) 1 else 5,
            shape = MaterialTheme.shapes.small,
        )
    }
}

@Composable
fun Selector(
    options: List<String>,
    selectedIndex: Int,
    onSelect: (Int) -> Unit,
    label: String,
) {
    var expanded by remember { mutableStateOf(false) }
    Column {
        Text(label, style = MaterialTheme.typography.labelMedium)
        // Web Select look: white surface, hairline border, on-surface text
        // (not the solid-green primary button).
        Button(
            onClick = { expanded = true },
            shape = MaterialTheme.shapes.small,
            colors = ButtonDefaults.buttonColors(
                containerColor = MaterialTheme.colorScheme.surface,
                contentColor = MaterialTheme.colorScheme.onSurface,
            ),
            border = androidx.compose.foundation.BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
        ) {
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

fun findPatient(doc: JSONObject, query: String): JSONObject? {
    val patients = arrayOf(doc, "patients")
    for (i in 0 until patients.length()) {
        val patient = patients.getJSONObject(i)
        if (patient.optString("mrn") == query.trim() || patient.optString("name") == query.trim()) {
            return patient
        }
    }
    return null
}

fun patientLabel(doc: JSONObject, patientId: String): String {
    val patients = arrayOf(doc, "patients")
    for (i in 0 until patients.length()) {
        val patient = patients.getJSONObject(i)
        if (patient.optString("id") == patientId) return patient.optString("name")
    }
    return ""
}

fun blankVisit(id: String, patientId: String, openedAt: String): JSONObject =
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


// Referenced for future locale-aware rendering; ISO_INSTANT formatting is used via Instant.
@Suppress("unused")
private val ISO_FORMATTER: DateTimeFormatter = DateTimeFormatter.ISO_INSTANT

/** Web-style card section (ADR-0034 tokens): white surface, hairline
 * border, 8dp radius, titled — mirrors the web app's Panel/Card. */
@Composable
fun SectionCard(title: String, content: @Composable androidx.compose.foundation.layout.ColumnScope.() -> Unit) {
    androidx.compose.material3.Card(
        shape = MaterialTheme.shapes.medium,
        colors = androidx.compose.material3.CardDefaults.cardColors(
            containerColor = MaterialTheme.colorScheme.surface,
        ),
        border = androidx.compose.foundation.BorderStroke(
            1.dp,
            MaterialTheme.colorScheme.outline,
        ),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(
            modifier = Modifier.padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            if (title.isNotEmpty()) {
                Text(
                    title,
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = androidx.compose.ui.text.font.FontWeight.SemiBold,
                )
            }
            content()
        }
    }
}

/** Web-style primary button: solid token green, 6dp radius (the web
 * app's Button), instead of Material 3's pill shape. */
@Composable
fun PrimaryButton(
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    content: @Composable androidx.compose.foundation.layout.RowScope.() -> Unit,
) {
    androidx.compose.material3.Button(
        onClick = onClick,
        modifier = modifier,
        shape = androidx.compose.foundation.shape.RoundedCornerShape(6.dp),
        content = content,
    )
}
