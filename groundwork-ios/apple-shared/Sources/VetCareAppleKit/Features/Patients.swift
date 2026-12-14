import SwiftUI

public struct PatientsView: View {
    @ObservedObject var store: VetCareStore

    public init(store: VetCareStore) { self.store = store }
    @State private var query = ""
    @State private var name = ""
    @State private var speciesIndex = 0
    @State private var sexIndex = 0
    @State private var breed = ""
    @State private var birthDate = ""
    @State private var ownerName = ""
    @State private var ownerPhone = ""
    @State private var selectedPatientId: String?
    @State private var showAttachImporter = false
    @State private var previewData: Data?
    @State private var previewCaption = ""

    public var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                Text("Patients").font(.custom(VetCareFont.bold, size: 22, relativeTo: .title2))
                TextField("Search by name or MRN", text: $query)
                let patients = records(store.clinic, "patients").filter {
                    query.isEmpty || stringField($0, "name").localizedCaseInsensitiveContains(query) || stringField($0, "mrn").localizedCaseInsensitiveContains(query)
                }
                ForEach(patients, id: \.idHash) { patient in
                    let ownerId = stringField(patient, "ownerId")
                    let owner = records(store.clinic, "owners").first { stringField($0, "id") == ownerId }
                    Text("\(stringField(patient, "name")) · \(stringField(patient, "mrn")) · \(stringField(patient, "species")) \(stringField(patient, "breed")) · \(owner.map { stringField($0, "name") } ?? "")")
                        .vetCardRow().onTapGesture { selectedPatientId = stringField(patient, "id") }
                }
                if let selected = records(store.clinic, "patients").first(where: { stringField($0, "id") == (selectedPatientId ?? "") }) {
                    SectionCard("Patient profile") {
                    let owner = records(store.clinic, "owners").first { stringField($0, "id") == stringField(selected, "ownerId") }
                    Text("\(stringField(selected, "name")) · \(stringField(selected, "mrn")) · \(stringField(selected, "species")) \(stringField(selected, "breed"))")
                    Text("Sex \(stringField(selected, "sex")) · Born \(stringField(selected, "birthDate")) · Weight \(stringField(selected, "weightKg")) · Chip \(stringField(selected, "microchip"))")
                    Text("Owner: \(owner.map { stringField($0, "name") } ?? "") · \(owner.map { stringField($0, "phone") } ?? "") · \(owner.map { stringField($0, "email") } ?? "")")
                    Text("Visit history").bold()
                    ForEach(records(store.clinic, "visits").filter { stringField($0, "patientId") == stringField(selected, "id") }, id: \.idHash) { visit in
                        Text("• \(stringField(visit, "openedAt")) — \(stringField(visit, "cc"))")
                    }
                    Text("Files").bold()
                    ForEach(records(store.clinic, "attachments").filter { stringField($0, "patientId") == stringField(selected, "id") }, id: \.idHash) { attachment in
                        HStack {
                            Text("• \(stringField(attachment, "caption")) · \(stringField(attachment, "kind")) · \(attachment["bytes"] as? Int ?? 0) bytes")
                            Spacer()
                            if stringField(attachment, "kind") == "photo" {
                                Button("View") { viewPhoto(attachment) }
                            }
                            Button("Delete") { deleteAttachment(attachment) }
                        }
                    }
                    HStack {
                        Button("Attach file") { showAttachImporter = true }
                        Button("Start visit") { startVisitForSelected(selected) }
                    }
                    .fileImporter(isPresented: $showAttachImporter, allowedContentTypes: [.data]) { result in
                        if case .success(let url) = result { attachFile(at: url, to: selected) }
                    }
                    .sheet(isPresented: Binding(get: { previewData != nil }, set: { if !$0 { previewData = nil } })) {
                        if let data = previewData {
                            VStack {
                                PhotoImageView(data: data)
                                Text(previewCaption)
                            }
                            .padding()
                        }
                    }
                    }
                }
                SectionCard("Register a patient") {
                TextField("Patient name", text: $name)
                Picker("Species", selection: $speciesIndex) {
                    ForEach(speciesOptions.indices, id: \.self) { Text(speciesOptions[$0]).tag($0) }
                }
                TextField("Breed", text: $breed)
                Picker("Sex", selection: $sexIndex) {
                    ForEach(sexOptions.indices, id: \.self) { Text(sexOptions[$0]).tag($0) }
                }
                TextField("Birth date (YYYY-MM-DD, optional)", text: $birthDate)
                TextField("Owner name", text: $ownerName)
                TextField("Owner phone", text: $ownerPhone)
                Button("Register patient", action: register)
                    .buttonStyle(.borderedProminent)
                }
            }
            .padding()
        }
    }

    private func viewPhoto(_ attachment: [String: Any]) {
        let key = stringField(attachment, "storageKey")
        let lookupKey = key.isEmpty ? stringField(attachment, "id") : key
        Task.detached {
            let result = store.engine.loadPhoto(key: lookupKey)
            await MainActor.run {
                switch result {
                case .success(let dataUrl):
                    let encoded = dataUrl.split(separator: ",", maxSplits: 1).last.map(String.init) ?? ""
                    if let data = Data(base64Encoded: encoded) {
                        previewCaption = stringField(attachment, "caption")
                        previewData = data
                    } else {
                        store.status = "⚠ Photo bytes are unreadable."
                    }
                case .failure(let error):
                    store.status = "⚠ \(error.localizedDescription)"
                }
            }
        }
    }

    private func deleteAttachment(_ attachment: [String: Any]) {
        let key = stringField(attachment, "storageKey")
        if !key.isEmpty { _ = store.engine.deletePhoto(key: key) }
        _ = store.engine.deletePhoto(key: stringField(attachment, "id"))
        let action: [String: Any] = [
            "type": "attachment.remove",
            "attachmentId": stringField(attachment, "id"),
        ]
        switch store.engine.applyClinicAction(action) {
        case .success(let value):
            if let document = value["document"] as? [String: Any] {
                store.clinic = document
                store.reload()
            }
        case .failure(let error):
            store.status = "⚠ \(error.localizedDescription)"
        }
    }

    private func attachFile(at url: URL, to patient: [String: Any]) {
        let accessing = url.startAccessingSecurityScopedResource()
        defer { if accessing { url.stopAccessingSecurityScopedResource() } }
        guard let data = try? Data(contentsOf: url) else {
            store.status = "⚠ could not read the selected file"
            return
        }
        let ext = url.pathExtension.lowercased()
        let (mime, kind): (String, String) = { switch ext {
        case "jpg", "jpeg": return ("image/jpeg", "photo")
        case "png": return ("image/png", "photo")
        case "webp": return ("image/webp", "photo")
        case "gif": return ("image/gif", "photo")
        case "pdf": return ("application/pdf", "document")
        default: return ("application/octet-stream", "document")
        } }()
        let attachmentId = UUID().uuidString
        let dataUrl = "data:\(mime);base64,\(data.base64EncodedString())"
        let savedKey: String
        switch store.engine.savePhoto(id: attachmentId, dataUrl: dataUrl) {
        case .success(let key): savedKey = key
        case .failure(let error):
            store.status = "⚠ \(error.localizedDescription)"
            return
        }
        let record: [String: Any] = [
            "id": attachmentId, "patientId": stringField(patient, "id"), "kind": kind,
            "caption": url.lastPathComponent, "mime": mime, "bytes": data.count,
            "storage": "local-file", "storageKey": savedKey,
            "contentHash": "",
            "createdAt": nowISO(),
        ]
        let action: [String: Any] = ["type": "attachment.add", "attachment": record]
        switch store.engine.applyClinicAction(action) {
        case .success(let value):
            if let document = value["document"] as? [String: Any] {
                store.clinic = document
                store.reload()
            }
            store.status = "File attached."
        case .failure(let error):
            store.status = "⚠ \(error.localizedDescription)"
        }
    }

    private func startVisitForSelected(_ patient: [String: Any]) {
        let action: [String: Any] = ["type": "visit.start", "patientId": stringField(patient, "id")]
        switch store.engine.applyClinicAction(action) {
        case .success(let value):
            if let document = value["document"] as? [String: Any] {
                store.clinic = document
                store.reload()
            }
            let visitId = (value["result"] as? [String: Any])?["visitId"] as? String
            store.pendingVisitId = visitId
            store.selectedTab = "visits"
            store.status = "Visit started — fill the encounter under Visits."
        case .failure(let error):
            store.status = "⚠ \(error.localizedDescription)"
        }
    }

    private func register() {
        guard !name.isEmpty, !ownerName.trimmingCharacters(in: .whitespaces).isEmpty, !ownerPhone.isEmpty else {
            store.status = "⚠ Patient name, owner name and owner phone are required."
            return
        }
        let year = Calendar.current.component(.year, from: Date())
        let action: [String: Any] = [
            "type": "patient.register",
            "ownerName": ownerName,
            "ownerPhone": ownerPhone,
            "patient": [
                "name": name,
                "species": speciesOptions[speciesIndex],
                "breed": breed,
                "sex": sexOptions[sexIndex],
                "birthDate": birthDate,
                "weightKg": "",
            ],
            "year": year,
        ]
        switch store.engine.applyClinicAction(action) {
        case .success(let value):
            if let document = value["document"] as? [String: Any] {
                store.clinic = document
                store.reload()
            }
            let mrn = (value["result"] as? [String: Any])?["mrn"] as? String ?? ""
            store.status = "Registered with MRN \(mrn)."
        case .failure(let error):
            store.status = "⚠ \(error.localizedDescription)"
        }
    }
}


