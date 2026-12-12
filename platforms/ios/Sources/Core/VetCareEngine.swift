import Foundation
import VetCareFFI

public enum VetCareError: Error, LocalizedError {
    case engineOpenFailed
    case callFailed(String)
    case message(String)

    public var errorDescription: String? {
        switch self {
        case .engineOpenFailed: return "failed to open the VetCare store"
        case .callFailed(let message): return message
        case .message(let message): return message
        }
    }
}

/// Swift wrapper over the shared Rust core C ABI (`core/vetcare-ffi`,
/// ADR-0034). One generic dispatch — `call(_:payload:)` — mirrors the
/// Android JNI bridge and the Windows P/Invoke surface: method name +
/// JSON payload in, `{"ok":true,"value":…}` / `{"ok":false,"error":…}`
/// out.
public final class VetCareEngine {
    private var handle: UnsafeMutableRawPointer?

    // Keep in step with core/vetcare-ffi VERSION (the version handshake).
    private static let expectedVersion = "0.3.0"

    public init(dataDirectory: URL) throws {
        let coreVersion = String(cString: vetcare_version())
        guard coreVersion == Self.expectedVersion else {
            throw VetCareError.message("core version mismatch: expected \(Self.expectedVersion), got \(coreVersion) — update the app")
        }
        try FileManager.default.createDirectory(at: dataDirectory, withIntermediateDirectories: true)
        handle = vetcare_engine_open(dataDirectory.path)
        if handle == nil { throw VetCareError.engineOpenFailed }
    }

    deinit {
        if let handle { vetcare_engine_close(handle) }
    }

    public func call(_ method: String, payload: [String: Any] = [:]) -> [String: Any] {
        guard let handle else { return ["ok": false, "error": "engine is not open"] }
        let payloadData = (try? JSONSerialization.data(withJSONObject: payload)) ?? Data("{}".utf8)
        let payloadText = String(data: payloadData, encoding: .utf8) ?? "{}"
        let replyPointer = vetcare_engine_call(handle, method, payloadText)
        guard let replyPointer else { return ["ok": false, "error": "core returned no reply"] }
        defer { vetcare_free_string(replyPointer) }
        let replyText = String(cString: replyPointer)
        let object = (try? JSONSerialization.jsonObject(with: Data(replyText.utf8))) as? [String: Any]
        return object ?? ["ok": false, "error": "core reply was not JSON"]
    }

    private func value(_ reply: [String: Any]) -> Result<Any, VetCareError> {
        if reply["ok"] as? Bool == true {
            return .success(reply["value"] ?? NSNull())
        }
        return .failure(.callFailed(reply["error"] as? String ?? "core call failed"))
    }

    /// Success(nil) means no clinic has been created yet; failure means
    /// the load itself failed — callers must not conflate the two.
    public func loadClinic() -> Result<[String: Any]?, VetCareError> {
        switch value(call("loadClinic")) {
        case .failure(let error):
            return .failure(error)
        case .success(let raw):
            guard let dict = raw as? [String: Any] else { return .success(nil) }
            if dict["document"] is NSNull { return .success(nil) }
            return .success(dict["document"] as? [String: Any])
        }
    }

    public func saveClinic(_ document: [String: Any]) -> Result<Void, VetCareError> {
        value(call("saveClinic", payload: ["document": document])).map { _ in () }
    }

    public func loadPharmacy() -> Result<[String: Any]?, VetCareError> {
        switch value(call("loadPharmacy")) {
        case .failure(let error):
            return .failure(error)
        case .success(let raw):
            guard let dict = raw as? [String: Any] else { return .success(nil) }
            if dict["document"] is NSNull { return .success(nil) }
            return .success(dict["document"] as? [String: Any])
        }
    }

    public func savePharmacy(_ document: [String: Any]) -> Result<Void, VetCareError> {
        value(call("savePharmacy", payload: ["document": document])).map { _ in () }
    }

    public func newClinicDocument(id: String, name: String, timezone: String) -> Result<[String: Any], VetCareError> {
        value(call("newClinicDocument", payload: ["id": id, "name": name, "timezone": timezone]))
            .map { ($0 as? [String: Any]) ?? [:] }
    }

    public func newPharmacyDocument(id: String, name: String, timezone: String) -> Result<[String: Any], VetCareError> {
        value(call("newPharmacyDocument", payload: ["id": id, "name": name, "timezone": timezone]))
            .map { ($0 as? [String: Any]) ?? [:] }
    }

    public func nextMrn(document: [String: Any], year: Int) -> Result<String, VetCareError> {
        value(call("nextMrn", payload: ["document": document, "year": year]))
            .flatMap { raw in
                guard let mrn = raw as? String else { return .failure(.message("core returned no MRN")) }
                return .success(mrn)
            }
    }

    public func hasClash(document: [String: Any], vetName: String, startsAt: String, durationMin: Int, excludeId: String? = nil) -> Result<Bool, VetCareError> {
        var payload: [String: Any] = ["document": document, "vetName": vetName, "startsAt": startsAt, "durationMin": durationMin]
        if let excludeId { payload["excludeId"] = excludeId }
        return value(call("hasClash", payload: payload)).map { ($0 as? Bool) ?? false }
    }

    public func batchQuantity(pharmacy: [String: Any], batchId: String) -> Result<Double, VetCareError> {
        value(call("batchQuantity", payload: ["document": pharmacy, "batchId": batchId]))
            .flatMap { raw in
                guard let quantity = raw as? Double else { return .failure(.message("core returned no quantity")) }
                return .success(quantity)
            }
    }

    /// Applies a clinic action in the core: intent in, saved document +
    /// result out (`{document, result}` from `vetcare_domain::actions`).
    public func applyClinicAction(_ action: [String: Any]) -> Result<[String: Any], VetCareError> {
        value(call("applyClinicAction", payload: ["action": action]))
            .map { ($0 as? [String: Any]) ?? [:] }
    }

    public func allocateFefo(pharmacy: [String: Any], productId: String, quantity: Double) -> Result<[[String: Any]], VetCareError> {
        value(call("allocateFefo", payload: ["document": pharmacy, "productId": productId, "quantity": quantity]))
            .map { ($0 as? [[String: Any]]) ?? [] }
    }

    public func databaseStatus() -> [String: Any] {
        guard case .success(let value) = value(call("databaseStatus")),
              let status = value as? [String: Any]
        else { return [:] }
        return status
    }

    public func backupCreate(document: [String: Any], path: String) -> Result<[String: Any], VetCareError> {
        value(call("backupCreate", payload: ["document": document, "path": path]))
            .map { ($0 as? [String: Any]) ?? [:] }
    }

    public func backupRestore(path: String) -> Result<[String: Any], VetCareError> {
        value(call("backupRestore", payload: ["path": path]))
            .map { ($0 as? [String: Any]) ?? [:] }
    }

    public func canTransition(from: String, to: String) -> Bool {
        guard case .success(let result) = value(call("canTransition", payload: ["from": from, "to": to])),
              let allowed = result as? Bool
        else { return false }
        return allowed
    }

    /// Applies a pharmacy action in the core (product/stock/sale intents):
    /// returns `{document, result}`; the core has already saved.
    public func applyPharmacyAction(_ action: [String: Any]) -> Result<[String: Any], VetCareError> {
        value(call("applyPharmacyAction", payload: ["action": action]))
            .map { ($0 as? [String: Any]) ?? [:] }
    }

    public func snapshots() -> [[String: Any]] {
        guard case .success(let raw) = value(call("snapshots")),
              let list = raw as? [[String: Any]]
        else { return [] }
        return list
    }

    public func loadPhoto(key: String) -> Result<String, VetCareError> {
        value(call("loadPhoto", payload: ["key": key])).flatMap { raw in
            guard let url = raw as? String else { return .failure(.message("core returned no photo")) }
            return .success(url)
        }
    }

    public func syncRegisterDevice(config: [String: Any]) -> Result<[String: Any], VetCareError> {
        value(call("syncRegisterDevice", payload: ["config": config]))
            .map { ($0 as? [String: Any]) ?? [:] }
    }

    public func syncPush(config: [String: Any], baseVersion: Int, requestId: String, document: [String: Any]) -> Result<[String: Any], VetCareError> {
        value(call("syncPush", payload: ["config": config, "baseVersion": baseVersion, "requestId": requestId, "document": document]))
            .map { ($0 as? [String: Any]) ?? [:] }
    }

    public func syncPull(config: [String: Any], since: Int = 0) -> Result<[String: Any], VetCareError> {
        value(call("syncPull", payload: ["config": config, "since": since]))
            .map { ($0 as? [String: Any]) ?? [:] }
    }

    /// CSV import: returns (newDocument, report) from the core importer.
    public func importCsv(document: [String: Any], text: String, source: String = "a spreadsheet") -> Result<([String: Any], [String: Any]), VetCareError> {
        value(call("importCsv", payload: ["document": document, "text": text, "source": source])).map { raw in
            let dict = raw as? [String: Any] ?? [:]
            return (dict["document"] as? [String: Any] ?? [:], dict["report"] as? [String: Any] ?? [:])
        }
    }
}
