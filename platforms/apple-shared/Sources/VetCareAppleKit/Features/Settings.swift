import SwiftUI

public struct SettingsView: View {
    @ObservedObject var store: VetCareStore

    public init(store: VetCareStore) { self.store = store }
    @State private var name = ""
    @State private var address = ""
    @State private var phone = ""
    @State private var email = ""
    @State private var pharmacyName = ""
    @State private var backupPath = ""
    @State private var syncUrl = ""
    @State private var syncToken = ""
    @State private var syncClinicId = ""
    @State private var syncDeviceId = ""
    @State private var syncDeviceName = "Front desk"
    @State private var snapshots: [[String: Any]] = []
    @State private var showImportImporter = false

    public var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                Text("Settings").font(.title2).bold()
                Text("Clinic profile").bold()
                TextField("Clinic name", text: $name)
                TextField("Address", text: $address)
                TextField("Phone", text: $phone)
                TextField("Email", text: $email)
                TextField("Pharmacy name", text: $pharmacyName)
                Button("Save settings", action: save).buttonStyle(.borderedProminent)
                let dbStatus = store.engine.databaseStatus()
                Text("Database \((dbStatus["ok"] as? Bool) == true ? "healthy" : "needs attention") · \(records(store.clinic, "patients").count) patients · \(records(store.clinic, "visits").count) visits")
                Divider()
                Text("Backup (one ZIP: document + photos)").bold()
                TextField("Backup file path", text: $backupPath)
                Button("Create backup", action: createBackup)
                Button("Restore backup", action: restoreBackup)
                Button("Export clinic records as JSON", action: exportJSON)
                Divider()
                Text("Daily snapshots").bold()
                ForEach(snapshots.indices, id: \.self) { index in
                    let snapshot = snapshots[index]
                    HStack {
                        Text("\(stringField(snapshot, "file")) · \(((snapshot["manifest"] as? [String: Any])?["createdAt"] as? String) ?? "")")
                        Spacer()
                        Button("Restore") { restoreSnapshot(snapshot) }
                    }
                }
                Button("Refresh snapshots") { loadSnapshots() }
                Divider()
                Text("Synchronization (server/)").bold()
                Text("Share one clinic document between devices. Stored on this device only.")
                TextField("Server URL", text: $syncUrl)
                TextField("Token (administrator or device)", text: $syncToken)
                TextField("Clinic ID", text: $syncClinicId)
                TextField("Device ID", text: $syncDeviceId)
                TextField("Device name", text: $syncDeviceName)
                Button("Save sync settings") {
                    switch store.engine.syncConfigure(config: syncConfig()) {
                    case .success: store.status = "Sync settings saved on this device."
                    case .failure(let error): store.status = "⚠ \(error.localizedDescription)"
                    }
                }
                Button("Register this device", action: registerDeviceSync)
                Button("Push now", action: pushSync)
                Button("Pull & apply server copy", action: pullSync)
                Divider()
                Text("Import — CSV spreadsheet").bold()
                Button("Import CSV") { showImportImporter = true }
                .fileImporter(isPresented: $showImportImporter, allowedContentTypes: [.data]) { result in
                    if case .success(let url) = result { importCsvFile(at: url) }
                }
            }
            .padding()
        }
        .onAppear {
            loadSnapshots()
            let clinic = store.clinic["clinic"] as? [String: Any] ?? [:]
            name = stringField(clinic, "name")
            address = stringField(clinic, "address")
            phone = stringField(clinic, "phone")
            email = stringField(clinic, "email")
            pharmacyName = stringField(store.pharmacy["pharmacy"] as? [String: Any] ?? [:], "name")
            if backupPath.isEmpty {
                backupPath = store.dataDirectory.appendingPathComponent("vetcare-backup.zip").path
            }
            let syncFile = store.dataDirectory.appendingPathComponent("sync-state.json")
            if let data = try? Data(contentsOf: syncFile),
               let saved = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] {
                syncUrl = saved["baseUrl"] as? String ?? ""
                syncToken = saved["token"] as? String ?? ""
                syncClinicId = (saved["clinicId"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? stringField(store.clinic["clinic"] as? [String: Any] ?? [:], "id")
                syncDeviceId = (saved["deviceId"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? UUID().uuidString
                syncDeviceName = saved["deviceName"] as? String ?? "Front desk"
            } else {
                syncClinicId = stringField(store.clinic["clinic"] as? [String: Any] ?? [:], "id")
                syncDeviceId = UUID().uuidString
            }
        }
    }

    private func loadSnapshots() {
        Task.detached {
            let loaded = store.engine.snapshots()
            await MainActor.run { snapshots = loaded }
        }
    }

    private func restoreSnapshot(_ snapshot: [String: Any]) {
        let path = stringField(snapshot, "path")
        Task.detached {
            let result = store.engine.backupRestore(path: path)
            await MainActor.run {
                switch result {
                case .success:
                    store.reload()
                    loadSnapshots()
                    store.status = "Snapshot restored."
                case .failure(let error):
                    store.status = "⚠ \(error.localizedDescription)"
                }
            }
        }
    }

    private func syncConfig() -> [String: Any] {
        [
            "baseUrl": syncUrl, "token": syncToken, "clinicId": syncClinicId,
            "deviceId": syncDeviceId, "deviceName": syncDeviceName,
        ]
    }

    private func registerDeviceSync() {
        let config = syncConfig()
        Task.detached {
            _ = store.engine.syncConfigure(config: config)
            let result = store.engine.syncRegister()
            await MainActor.run {
                switch result {
                case .success: store.status = "Device registered."
                case .failure(let error): store.status = "⚠ \(error.localizedDescription)"
                }
            }
        }
    }

    private func pushSync() {
        let config = syncConfig()
        Task.detached {
            _ = store.engine.syncConfigure(config: config)
            let result = store.engine.syncPush()
            await MainActor.run {
                switch result {
                case .success: store.status = "Pushed to the sync server."
                case .failure(let error): store.status = "⚠ \(error.localizedDescription)"
                }
            }
        }
    }

    private func pullSync() {
        let config = syncConfig()
        Task.detached {
            _ = store.engine.syncConfigure(config: config)
            let result = store.engine.syncPull()
            await MainActor.run {
                switch result {
                case .success(let value):
                    if let document = value["document"] as? [String: Any] {
                        store.clinic = document
                    }
                    store.reload()
                    store.status = "Server copy applied."
                case .failure(let error):
                    store.status = "⚠ \(error.localizedDescription)"
                }
            }
        }
    }

    private func importCsvFile(at url: URL) {
        let source = url.lastPathComponent
        Task.detached {
            let accessing = url.startAccessingSecurityScopedResource()
            let text = try? String(contentsOf: url, encoding: .utf8)
            if accessing { url.stopAccessingSecurityScopedResource() }
            guard let text else {
                await MainActor.run { store.status = "⚠ could not read the selected file" }
                return
            }
            let rowsResult = store.engine.parseCsv(text: text)
            let rows: [[String: Any]]
            switch rowsResult {
            case .success(let parsed): rows = parsed
            case .failure(let error):
                await MainActor.run { store.status = "⚠ \(error.localizedDescription)" }
                return
            }
            let year = Calendar.current.component(.year, from: Date())
            let action: [String: Any] = [
                "type": "import.apply",
                "rows": rows,
                "source": source,
                "year": year,
            ]
            let result = store.engine.applyClinicAction(action)
            await MainActor.run {
                switch result {
                case .success(let value):
                    if let newDocument = value["document"] as? [String: Any] {
                        store.clinic = newDocument
                    }
                    store.reload()
                    let report = value["result"] as? [String: Any] ?? [:]
                    let added = (report["patientsAdded"] as? NSNumber)?.intValue ?? 0
                    let skipped = (report["patientsSkipped"] as? NSNumber)?.intValue ?? 0
                    let visits = (report["visitsAdded"] as? NSNumber)?.intValue ?? 0
                    let owners = (report["ownersAdded"] as? NSNumber)?.intValue ?? 0
                    store.status = "Imported \(added) patients (\(skipped) skipped), \(visits) visits; \(owners) owners added."
                case .failure(let error):
                    store.status = "⚠ \(error.localizedDescription)"
                }
            }
        }
    }

    private func save() {
        let clinicAction: [String: Any] = [
            "type": "clinic.update",
            "patch": [
                "name": name, "address": address, "phone": phone, "email": email,
                "setupComplete": true,
            ] as [String: Any],
        ]
        switch store.engine.applyClinicAction(clinicAction) {
        case .failure(let error):
            store.status = "⚠ \(error.localizedDescription)"
            return
        case .success(let value):
            if let document = value["document"] as? [String: Any] { store.clinic = document }
        }
        let pharmacyAction: [String: Any] = [
            "type": "pharmacy.update",
            "patch": ["name": pharmacyName, "setupComplete": true] as [String: Any],
        ]
        switch store.engine.applyPharmacyAction(pharmacyAction) {
        case .failure(let error):
            store.status = "⚠ \(error.localizedDescription)"
            return
        case .success(let value):
            if let document = value["document"] as? [String: Any] { store.pharmacy = document }
        }
        store.reload()
        store.status = "Settings saved."
    }

    private func createBackup() {
        switch store.engine.backupCreate(document: store.clinic, path: backupPath) {
        case .success:
            store.status = "Backup written to \(backupPath)."
        case .failure(let error):
            store.status = "⚠ \(error.localizedDescription)"
        }
    }

    private func restoreBackup() {
        switch store.engine.backupRestore(path: backupPath) {
        case .success:
            store.reload()
            store.status = "Backup restored."
        case .failure(let error):
            store.status = "⚠ \(error.localizedDescription)"
        }
    }

    private func exportJSON() {
        let url = URL(fileURLWithPath: backupPath).deletingPathExtension().appendingPathExtension("json")
        do {
            let data = try JSONSerialization.data(withJSONObject: store.clinic, options: [.prettyPrinted])
            try data.write(to: url)
            store.status = "Records exported to \(url.path)."
        } catch {
            store.status = "⚠ \(error.localizedDescription)"
        }
    }
}

