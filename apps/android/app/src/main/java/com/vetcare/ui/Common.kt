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
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ArrowDropDown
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
import java.io.ByteArrayInputStream
import java.io.File
import java.time.Instant
import java.time.LocalDate
import java.time.YearMonth
import java.util.zip.ZipInputStream
import org.xmlpull.v1.XmlPullParser
import org.xmlpull.v1.XmlPullParserFactory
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
    Column(modifier = Modifier.fillMaxWidth()) {
        Text(
            label,
            style = MaterialTheme.typography.labelMedium,
            color = MaterialTheme.colorScheme.onSurface,
            modifier = Modifier.padding(bottom = 4.dp),
        )
        // Web Select look: full-width white surface, hairline border,
        // left-aligned value with a chevron (not the solid-green button).
        Button(
            onClick = { expanded = true },
            modifier = Modifier.fillMaxWidth(),
            shape = MaterialTheme.shapes.small,
            colors = ButtonDefaults.buttonColors(
                containerColor = MaterialTheme.colorScheme.surface,
                contentColor = MaterialTheme.colorScheme.onSurface,
            ),
            border = androidx.compose.foundation.BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = androidx.compose.ui.Alignment.CenterVertically,
            ) {
                Text(options.getOrElse(selectedIndex) { options.firstOrNull() ?: "—" })
                androidx.compose.material3.Icon(
                    Icons.Filled.ArrowDropDown,
                    contentDescription = null,
                )
            }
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

/** The clinic-local calendar day (`YYYY-MM-DD`) holding an ISO instant,
 * so 00:00–07:00 ICT events bucket onto the clinic day, not the
 * previous UTC day (web parity, BUG-13). */
fun clinicDayOf(iso: String): String = try {
    OffsetDateTime.parse(iso).withOffsetSameInstant(ZoneOffset.ofHours(7)).toLocalDate().toString()
} catch (e: Exception) {
    iso.take(10)
}

/** 6-week Monday-start grid of dates covering `month` (port of the web
 * `monthGrid`). */
fun monthGridDates(month: YearMonth): List<LocalDate> {
    val first = month.atDay(1)
    // DayOfWeek: Monday=1 .. Sunday=7; shift back to Monday.
    val monday = first.minusDays((first.dayOfWeek.value - 1).toLong())
    return (0 until 42).map { monday.plusDays(it.toLong()) }
}

/** Stock quantities can be fractional but never noisy (web `formatQuantity`). */
fun formatQuantity(value: Double): String {
    val text = String.format(java.util.Locale.US, "%,.2f", value)
    return text.removeSuffix(".00").removeSuffix("0").removeSuffix(".")
}

private fun csvCell(text: String): String =
    if (text.contains(',') || text.contains('"') || text.contains('\n')) {
        "\"" + text.replace("\"", "\"\"") + "\""
    } else {
        text
    }

private fun columnIndex(cellRef: String): Int? {
    var index = 0
    var seenLetter = false
    for (ch in cellRef) {
        if (ch.isLetter()) {
            seenLetter = true
            index = index * 26 + (ch.uppercaseChar() - 'A' + 1)
        } else break
    }
    return if (seenLetter) index - 1 else null
}

/**
 * Minimal .xlsx reader (zip of XML — no extra dependency): reads the
 * shared strings and the first worksheet, returning CSV text the core's
 * CSV importer understands (web SheetJS parity for the import flow).
 */
fun xlsxToCsv(bytes: ByteArray): Result<String> = try {
    var sharedStrings: List<String> = emptyList()
    var sheetXml: ByteArray? = null
    ZipInputStream(ByteArrayInputStream(bytes)).use { zip ->
        var entry = zip.nextEntry
        while (entry != null) {
            val name = entry.name
            when {
                name == "xl/sharedStrings.xml" -> sharedStrings = parseSharedStrings(zip.readBytes())
                name.startsWith("xl/worksheets/sheet") && name.endsWith(".xml") && sheetXml == null ->
                    sheetXml = zip.readBytes()
            }
            entry = zip.nextEntry
        }
    }
    val sheet = sheetXml ?: throw IllegalArgumentException("no worksheet found in the spreadsheet")
    Result.success(parseWorksheet(sheet, sharedStrings))
} catch (error: Exception) {
    Result.failure(error)
}

private fun newPullParser(xml: ByteArray): XmlPullParser {
    val factory = XmlPullParserFactory.newInstance()
    factory.isNamespaceAware = false
    val parser = factory.newPullParser()
    parser.setInput(ByteArrayInputStream(xml), "UTF-8")
    return parser
}

private fun parseSharedStrings(xml: ByteArray): List<String> {
    val parser = newPullParser(xml)
    val strings = mutableListOf<String>()
    var current: StringBuilder? = null
    var event = parser.eventType
    while (event != XmlPullParser.END_DOCUMENT) {
        when (event) {
            XmlPullParser.START_TAG -> if (parser.name == "si") current = StringBuilder()
            XmlPullParser.TEXT -> current?.append(parser.text ?: "")
            XmlPullParser.END_TAG -> if (parser.name == "si" && current != null) {
                strings.add(current.toString())
                current = null
            }
        }
        event = parser.next()
    }
    return strings
}

private fun parseWorksheet(xml: ByteArray, sharedStrings: List<String>): String {
    val parser = newPullParser(xml)
    val rows = mutableListOf<Map<Int, String>>()
    var row: MutableMap<Int, String>? = null
    var cellIndex = 0
    var cellType: String? = null
    var cellText: StringBuilder? = null
    var inInlineString = false
    var inValue = false
    var event = parser.eventType
    while (event != XmlPullParser.END_DOCUMENT) {
        when (event) {
            XmlPullParser.START_TAG -> when (parser.name) {
                "row" -> {
                    row = mutableMapOf()
                    cellIndex = 0
                }
                "c" -> {
                    cellIndex = columnIndex(parser.getAttributeValue(null, "r") ?: "") ?: cellIndex
                    cellType = parser.getAttributeValue(null, "t")
                    cellText = StringBuilder()
                }
                "is" -> inInlineString = true
                "v", "t" -> inValue = true
            }
            XmlPullParser.TEXT -> {
                if (inValue || inInlineString) {
                    cellText?.append(parser.text ?: "")
                }
            }
            XmlPullParser.END_TAG -> when (parser.name) {
                "v", "t" -> inValue = false
                "c" -> {
                    val raw = cellText?.toString() ?: ""
                    val value = if (cellType == "s") {
                        raw.trim().toIntOrNull()?.let { sharedStrings.getOrElse(it) { "" } } ?: ""
                    } else {
                        raw.trim()
                    }
                    row?.put(cellIndex, value)
                    cellIndex += 1
                    cellText = null
                    cellType = null
                }
                "is" -> inInlineString = false
                "row" -> {
                    row?.let { rows.add(it) }
                    row = null
                }
            }
        }
        event = parser.next()
    }
    return rows.joinToString("\n") { cells ->
        val width = (cells.keys.maxOrNull() ?: -1) + 1
        (0 until width).joinToString(",") { csvCell(cells[it] ?: "") }
    }
}

/** Web-style card section (ADR-0034 tokens): white surface, hairline
 * border, 8dp radius, titled — mirrors the web app's Panel/Card. */
@Composable
fun SectionCard(title: String, content: @Composable androidx.compose.foundation.layout.ColumnScope.() -> Unit) {
    androidx.compose.material3.Card(
        shape = MaterialTheme.shapes.medium,
        colors = androidx.compose.material3.CardDefaults.cardColors(
            containerColor = MaterialTheme.colorScheme.surface,
            // Explicit: the elevated card's computed container color is
            // not a scheme color, so M3's contentColorFor fallback can
            // resolve to the wrong (error) content color for children
            // without an explicit text color.
            contentColor = MaterialTheme.colorScheme.onSurface,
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
                    color = MaterialTheme.colorScheme.onSurface,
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
