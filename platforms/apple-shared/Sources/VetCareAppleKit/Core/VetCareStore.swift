import Foundation

/// App state over the shared core (mirrors the Android/Linux shells):
/// holds the clinic + pharmacy documents, prepends audit events, and
/// persists through `VetCareEngine` (validated in Rust on every save).
@MainActor
public final class VetCareStore: ObservableObject {
    public let engine: VetCareEngine
    public let dataDirectory: URL
    @Published public var clinic: [String: Any] = [:]
    @Published public var pharmacy: [String: Any] = [:]
    @Published public var status: String = ""
    /// Set when a patient-profile or appointment action starts a visit:
    /// the Visits tab opens it (see RootView pending-visit handling).
    @Published public var pendingVisitId: String?
    @Published public var selectedTab: String = "patients"
    /// True when the initial load FAILED (distinct from "no clinic yet"):
    /// creating a clinic is refused so a failed load can never overwrite
    /// the stored document.
    @Published public var loadFailed: Bool = false

    public init(engine: VetCareEngine, dataDirectory: URL) {
        self.engine = engine
        self.dataDirectory = dataDirectory
        engine.onExternalChange = { [weak self] in
            Task { @MainActor in self?.reload() }
        }
        reload()
    }

    public var setupComplete: Bool {
        ((clinic["clinic"] as? [String: Any])?["setupComplete"] as? Bool) ?? false
    }

    public func reload() {
        switch engine.loadClinic() {
        case .success(let loaded):
            if let loaded { clinic = loaded }
            loadFailed = false
        case .failure(let error):
            loadFailed = true
            status = "⚠ Could not load the clinic records (\(error.localizedDescription)). Your data is untouched — restart the app to retry."
        }
        switch engine.loadPharmacy() {
        case .success(let loaded):
            if let loaded { pharmacy = loaded }
        case .failure(let error):
            loadFailed = true
            if status.isEmpty {
                status = "⚠ Could not load the pharmacy records (\(error.localizedDescription))."
            }
        }
    }

    public func createClinic(name: String, timezone: String, pharmacyName: String) {
        guard !loadFailed else {
            status = "⚠ Records failed to load — restart the app instead of overwriting them."
            return
        }
        let tz = timezone.isEmpty ? "Asia/Bangkok" : timezone
        let clinicAction: [String: Any] = [
            "type": "clinic.create",
            "id": UUID().uuidString,
            "name": name,
            "timezone": tz,
        ]
        switch engine.applyClinicAction(clinicAction) {
        case .failure(let error):
            status = "⚠ \(error.localizedDescription)"
            return
        case .success(let value):
            if let document = value["document"] as? [String: Any] { clinic = document }
        }
        let pharmacyAction: [String: Any] = [
            "type": "pharmacy.create",
            "id": UUID().uuidString,
            "name": pharmacyName.isEmpty ? "\(name) Pharmacy" : pharmacyName,
            "timezone": tz,
        ]
        switch engine.applyPharmacyAction(pharmacyAction) {
        case .failure(let error):
            status = "⚠ \(error.localizedDescription)"
            return
        case .success(let value):
            if let document = value["document"] as? [String: Any] { pharmacy = document }
        }
        loadFailed = false
        reload()
        status = "Clinic created."
    }
}

func records(_ document: [String: Any], _ key: String) -> [[String: Any]] {
    document[key] as? [[String: Any]] ?? []
}

func setRecords(_ document: inout [String: Any], _ key: String, _ value: [[String: Any]]) {
    document[key] = value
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
