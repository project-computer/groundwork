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

    public init(dataDirectory: URL) throws {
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

    public func loadClinic() -> [String: Any]? {
        guard case .success(let value) = value(call("loadClinic")),
              let dict = value as? [String: Any],
              let document = dict["document"] as? [String: Any]
        else { return nil }
        return document
    }

    public func saveClinic(_ document: [String: Any]) -> Result<Void, VetCareError> {
        value(call("saveClinic", payload: ["document": document])).map { _ in () }
    }

    public func loadPharmacy() -> [String: Any]? {
        guard case .success(let value) = value(call("loadPharmacy")),
              let dict = value as? [String: Any],
              let document = dict["document"] as? [String: Any]
        else { return nil }
        return document
    }

    public func savePharmacy(_ document: [String: Any]) -> Result<Void, VetCareError> {
        value(call("savePharmacy", payload: ["document": document])).map { _ in () }
    }

    public func newClinicDocument(id: String, name: String, timezone: String) -> [String: Any] {
        guard case .success(let value) = value(call("newClinicDocument", payload: ["id": id, "name": name, "timezone": timezone])),
              let document = value as? [String: Any]
        else { return [:] }
        return document
    }

    public func newPharmacyDocument(id: String, name: String, timezone: String) -> [String: Any] {
        guard case .success(let value) = value(call("newPharmacyDocument", payload: ["id": id, "name": name, "timezone": timezone])),
              let document = value as? [String: Any]
        else { return [:] }
        return document
    }

    public func nextMrn(document: [String: Any], year: Int) -> String {
        guard case .success(let value) = value(call("nextMrn", payload: ["document": document, "year": year])),
              let mrn = value as? String
        else { return "PT-\(year)-0001" }
        return mrn
    }

    public func hasClash(document: [String: Any], vetName: String, startsAt: String, durationMin: Int, excludeId: String? = nil) -> Result<Bool, VetCareError> {
        var payload: [String: Any] = ["document": document, "vetName": vetName, "startsAt": startsAt, "durationMin": durationMin]
        if let excludeId { payload["excludeId"] = excludeId }
        return value(call("hasClash", payload: payload)).map { ($0 as? Bool) ?? false }
    }

    public func batchQuantity(pharmacy: [String: Any], batchId: String) -> Double {
        guard case .success(let value) = value(call("batchQuantity", payload: ["document": pharmacy, "batchId": batchId])),
              let quantity = value as? Double
        else { return 0 }
        return quantity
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
