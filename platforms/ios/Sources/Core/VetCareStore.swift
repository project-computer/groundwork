import Foundation

/// App state over the shared core (mirrors the Android/Linux shells):
/// holds the clinic + pharmacy documents, prepends audit events, and
/// persists through `VetCareEngine` (validated in Rust on every save).
@MainActor
final class VetCareStore: ObservableObject {
    let engine: VetCareEngine
    let dataDirectory: URL
    @Published var clinic: [String: Any] = [:]
    @Published var pharmacy: [String: Any] = [:]
    @Published var status: String = ""
    /// Set when a patient-profile or appointment action starts a visit:
    /// the Visits tab opens it (see RootView pending-visit handling).
    @Published var pendingVisitId: String?
    @Published var selectedTab: String = "patients"

    init(engine: VetCareEngine, dataDirectory: URL) {
        self.engine = engine
        self.dataDirectory = dataDirectory
        reload()
    }

    var setupComplete: Bool {
        ((clinic["clinic"] as? [String: Any])?["setupComplete"] as? Bool) ?? false
    }

    func reload() {
        if let loaded = engine.loadClinic() { clinic = loaded }
        if let loaded = engine.loadPharmacy() { pharmacy = loaded }
    }

    func saveClinic() {
        switch engine.saveClinic(clinic) {
        case .success:
            reload()
            status = "Saved."
        case .failure(let error):
            status = "⚠ \(error.localizedDescription)"
        }
    }

    func savePharmacy() {
        switch engine.savePharmacy(pharmacy) {
        case .success:
            reload()
            status = "Saved."
        case .failure(let error):
            status = "⚠ \(error.localizedDescription)"
        }
    }

    func createClinic(name: String, timezone: String, pharmacyName: String) {
        let tz = timezone.isEmpty ? "Asia/Bangkok" : timezone
        clinic = engine.newClinicDocument(id: UUID().uuidString, name: name, timezone: tz)
        pharmacy = engine.newPharmacyDocument(
            id: UUID().uuidString,
            name: pharmacyName.isEmpty ? "\(name) Pharmacy" : pharmacyName,
            timezone: tz
        )
        saveClinic()
        savePharmacy()
    }
}

func records(_ document: [String: Any], _ key: String) -> [[String: Any]] {
    document[key] as? [[String: Any]] ?? []
}

func setRecords(_ document: inout [String: Any], _ key: String, _ value: [[String: Any]]) {
    document[key] = value
}

func addAudit(_ document: inout [String: Any], action: String, entityType: String, entityId: String, summary: String) {
    var events = records(document, "audit")
    events.insert([
        "id": UUID().uuidString,
        "action": action,
        "entityType": entityType,
        "entityId": entityId,
        "summary": summary,
        "occurredAt": ISO8601DateFormatter().string(from: Date()),
        "version": 1,
    ], at: 0)
    document["audit"] = events
}

func nowISO() -> String {
    ISO8601DateFormatter().string(from: Date())
}

/// Form time → RFC 3339 UTC. Accepts ISO-8601 and `YYYY-MM-DD HH:MM` (UTC).
func parseFormTime(_ text: String) -> Result<String, VetCareError> {
    let trimmed = text.trimmingCharacters(in: .whitespaces)
    let iso = ISO8601DateFormatter()
    if let date = iso.date(from: trimmed) {
        return .success(iso.string(from: date))
    }
    let formatter = DateFormatter()
    formatter.locale = Locale(identifier: "en_US_POSIX")
    formatter.timeZone = TimeZone(secondsFromGMT: 0)
    for format in ["yyyy-MM-dd HH:mm", "yyyy-MM-dd'T'HH:mm"] {
        formatter.dateFormat = format
        if let date = formatter.date(from: trimmed) {
            return .success(iso.string(from: date))
        }
    }
    return .failure(.message("Use YYYY-MM-DD HH:MM (UTC)"))
}

func bahtToMinor(_ text: String) -> Result<Int, VetCareError> {
    if let value = Double(text.trimmingCharacters(in: .whitespaces)) {
        return .success(Int((value * 100).rounded()))
    }
    return .failure(.message("“\(text)” is not an amount"))
}

func stringField(_ record: [String: Any], _ key: String) -> String {
    record[key] as? String ?? ""
}

func findPatient(_ document: [String: Any], query: String) -> [String: Any]? {
    let needle = query.trimmingCharacters(in: .whitespaces)
    return records(document, "patients").first {
        stringField($0, "mrn") == needle || stringField($0, "name") == needle
    }
}

func patientName(_ document: [String: Any], patientId: String) -> String {
    records(document, "patients").first { stringField($0, "id") == patientId }
        .map { stringField($0, "name") } ?? ""
}

func blankVisit(id: String, patientId: String, openedAt: String) -> [String: Any] {
    [
        "id": id,
        "patientId": patientId,
        "openedAt": openedAt,
        "cc": "",
        "hx": "",
        "pe": ["weightKg": "", "tempC": "", "heartRate": "", "respRate": "", "notes": ""],
        "assessment": ["notes": "", "diagnoses": [Any]()],
        "tx": ["items": [Any]()],
        "rx": ["items": [Any]()],
        "plan": ["text": ""],
        "version": 1,
    ]
}
