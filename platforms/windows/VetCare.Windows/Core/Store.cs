using System.Globalization;
using System.Text.Json.Nodes;

namespace VetCare.Windows.Core;

/// App state over the shared core (mirrors the Android/Swift shells):
/// holds the clinic + pharmacy documents, prepends audit events, and
/// persists through [Engine] (validated in Rust on every save).
public sealed class Store
{
    public Engine Engine { get; }
    public string DataDirectory { get; }
    public JsonObject Clinic { get; private set; } = new();
    public JsonObject Pharmacy { get; private set; } = new();
    public string Status { get; private set; } = "";

    public event Action? Changed;

    /// Set by patient/appointment actions that start a visit: MainWindow
    /// navigates to Visits, which opens this encounter and clears it.
    public string? PendingVisitId { get; set; }

    public event Action<string>? VisitRequested;

    /// True when a load FAILED (distinct from "no clinic yet"): creating
    /// a clinic is refused so a failed load can never overwrite data.
    public bool LoadFailed { get; private set; }

    /// Records the pending visit and asks MainWindow to navigate to it.
    /// (Events may only be invoked from their declaring type.)
    public void RequestVisit(string visitId)
    {
        PendingVisitId = visitId;
        VisitRequested?.Invoke(visitId);
    }

    public Store()
    {
        DataDirectory = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
            "com.vetclinic.desktop");
        Engine = new Engine(DataDirectory);
        Reload();
    }

    /// Sends a pharmacy intent to the core; adopts the returned document.
    public JsonObject ApplyPharmacyAction(JsonObject action)
    {
        var value = Engine.ApplyPharmacyAction(action);
        if (value["document"]?.AsObject() is { } document)
        {
            Pharmacy = document;
        }
        Changed?.Invoke();
        return value["result"]?.AsObject() ?? new JsonObject();
    }

    public bool SetupComplete =>
        Clinic["clinic"]?["setupComplete"]?.GetValue<bool>() ?? false;

    public void Reload()
    {
        try
        {
            Clinic = Engine.LoadClinic() ?? Clinic;
            Pharmacy = Engine.LoadPharmacy() ?? Pharmacy;
            LoadFailed = false;
        }
        catch (Exception error)
        {
            LoadFailed = true;
            Status = $"⚠ Could not load the clinic records ({error.Message}). Your data is untouched — restart the app to retry.";
        }
        Changed?.Invoke();
    }

    /// Sends an intent to the core; on success adopts the returned
    /// document (already saved by the engine) and returns the result node.
    public JsonObject ApplyClinicAction(JsonObject action)
    {
        var value = Engine.ApplyClinicAction(action);
        if (value["document"]?.AsObject() is { } document)
        {
            Clinic = document;
        }
        Changed?.Invoke();
        return value["result"]?.AsObject() ?? new JsonObject();
    }

    public void SetStatus(string message)
    {
        Status = message;
        Changed?.Invoke();
    }

    public void SaveClinic()
    {
        try
        {
            Engine.SaveClinic(Clinic);
            Reload();
            SetStatus("Saved.");
        }
        catch (Exception error)
        {
            SetStatus($"⚠ {error.Message}");
        }
    }

    public void SavePharmacy()
    {
        try
        {
            Engine.SavePharmacy(Pharmacy);
            Reload();
            SetStatus("Saved.");
        }
        catch (Exception error)
        {
            SetStatus($"⚠ {error.Message}");
        }
    }

    public void CreateClinic(string name, string timezone, string pharmacyName)
    {
        if (LoadFailed)
        {
            SetStatus("⚠ Records failed to load — restart the app instead of overwriting them.");
            return;
        }
        var tz = string.IsNullOrWhiteSpace(timezone) ? "Asia/Bangkok" : timezone.Trim();
        try
        {
            Clinic = Engine.NewClinicDocument(NewId(), name.Trim(), tz);
            Pharmacy = Engine.NewPharmacyDocument(
                NewId(),
                string.IsNullOrWhiteSpace(pharmacyName) ? $"{name.Trim()} Pharmacy" : pharmacyName.Trim(),
                tz);
        }
        catch (Exception error)
        {
            SetStatus($"⚠ {error.Message}");
            return;
        }
        SaveClinic();
        SavePharmacy();
    }

    public static string NewId() => Guid.NewGuid().ToString();

    public static string NowIso() =>
        DateTimeOffset.UtcNow.ToString("yyyy-MM-ddTHH:mm:ss.fffZ", CultureInfo.InvariantCulture);

    public static JsonArray Records(JsonObject document, string key) =>
        document[key] as JsonArray ?? new JsonArray();

    public static void SetRecords(JsonObject document, string key, JsonArray value) =>
        document[key] = value;

    public static void AddAudit(JsonObject document, string action, string entityType, string entityId, string summary)
    {
        var events = Records(document, "audit");
        events.Insert(0, new JsonObject
        {
            ["id"] = NewId(),
            ["action"] = action,
            ["entityType"] = entityType,
            ["entityId"] = entityId,
            ["summary"] = summary,
            ["occurredAt"] = NowIso(),
            ["version"] = 1,
        });
        document["audit"] = events;
    }

    /// Form time → RFC 3339 UTC. Accepts offset date-times and
    /// `YYYY-MM-DD HH:MM` read as UTC.
    public static bool TryParseFormTime(string text, out string iso)
    {
        var trimmed = text.Trim();
        if (DateTimeOffset.TryParse(trimmed, CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind, out var parsed))
        {
            iso = parsed.ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ", CultureInfo.InvariantCulture);
            return true;
        }
        foreach (var format in new[] { "yyyy-MM-dd HH:mm", "yyyy-MM-ddTHH:mm" })
        {
            if (DateTime.TryParseExact(trimmed, format, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var naive))
            {
                iso = new DateTimeOffset(DateTime.SpecifyKind(naive, DateTimeKind.Utc))
                    .ToString("yyyy-MM-ddTHH:mm:ssZ", CultureInfo.InvariantCulture);
                return true;
            }
        }
        iso = "";
        return false;
    }

    public static bool TryBahtToMinor(string text, out long minor)
    {
        if (double.TryParse(text.Trim(), NumberStyles.Float, CultureInfo.InvariantCulture, out var value))
        {
            minor = (long)Math.Round(value * 100);
            return true;
        }
        minor = 0;
        return false;
    }

    public static string Str(JsonObject record, string key) =>
        record[key]?.GetValue<string>() ?? "";

    public static JsonObject? FindPatient(JsonObject document, string query)
    {
        var needle = query.Trim();
        foreach (var node in Records(document, "patients"))
        {
            var patient = node!.AsObject();
            if (Str(patient, "mrn") == needle || Str(patient, "name") == needle)
            {
                return patient;
            }
        }
        return null;
    }

    public static string PatientName(JsonObject document, string patientId)
    {
        foreach (var node in Records(document, "patients"))
        {
            var patient = node!.AsObject();
            if (Str(patient, "id") == patientId)
            {
                return Str(patient, "name");
            }
        }
        return "";
    }

    public static JsonObject BlankVisit(string id, string patientId, string openedAt) => new()
    {
        ["id"] = id,
        ["patientId"] = patientId,
        ["openedAt"] = openedAt,
        ["cc"] = "",
        ["hx"] = "",
        ["pe"] = new JsonObject
        {
            ["weightKg"] = "", ["tempC"] = "", ["heartRate"] = "", ["respRate"] = "", ["notes"] = "",
        },
        ["assessment"] = new JsonObject { ["notes"] = "", ["diagnoses"] = new JsonArray() },
        ["tx"] = new JsonObject { ["items"] = new JsonArray() },
        ["rx"] = new JsonObject { ["items"] = new JsonArray() },
        ["plan"] = new JsonObject { ["text"] = "" },
        ["version"] = 1,
    };
}
