import SwiftUI

private let speciesOptions = ["Dog", "Cat", "Rabbit", "Bird", "Other"]
private let sexOptions = ["Male", "Female", "Male (neutered)", "Female (spayed)", "Unknown"]

struct OnboardingView: View {
    @ObservedObject var store: VetCareStore
    @State private var name = ""
    @State private var timezone = "Asia/Bangkok"
    @State private var pharmacyName = ""

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Welcome to VetCare").font(.title2).bold()
            Text("Name your clinic to create the local store. Everything stays on this device.")
            TextField("Clinic name", text: $name)
            TextField("Timezone (e.g. Asia/Bangkok)", text: $timezone)
            TextField("Pharmacy name (optional)", text: $pharmacyName)
            if !store.status.isEmpty { Text(store.status) }
            Button("Create clinic") {
                store.createClinic(name: name, timezone: timezone, pharmacyName: pharmacyName)
            }
            .buttonStyle(.borderedProminent)
            Spacer()
        }
        .padding()
    }
}

struct PatientsView: View {
    @ObservedObject var store: VetCareStore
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

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                Text("Patients").font(.title2).bold()
                TextField("Search by name or MRN", text: $query)
                let patients = records(store.clinic, "patients").filter {
                    query.isEmpty || stringField($0, "name").localizedCaseInsensitiveContains(query) || stringField($0, "mrn").localizedCaseInsensitiveContains(query)
                }
                ForEach(patients, id: \.idHash) { patient in
                    let ownerId = stringField(patient, "ownerId")
                    let owner = records(store.clinic, "owners").first { stringField($0, "id") == ownerId }
                    Text("\(stringField(patient, "name")) · \(stringField(patient, "mrn")) · \(stringField(patient, "species")) \(stringField(patient, "breed")) · \(owner.map { stringField($0, "name") } ?? "")")
                        .onTapGesture { selectedPatientId = stringField(patient, "id") }
                }
                if let selected = records(store.clinic, "patients").first(where: { stringField($0, "id") == (selectedPatientId ?? "") }) {
                    Divider()
                    Text("Patient profile").bold()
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
                Divider()
                Text("Register a patient").bold()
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
        if !key.isEmpty { store.engine.call("deletePhoto", payload: ["key": key]) }
        store.engine.call("deletePhoto", payload: ["key": stringField(attachment, "id")])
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
        let reply = store.engine.call("savePhoto", payload: ["id": attachmentId, "dataUrl": dataUrl])
        guard reply["ok"] as? Bool == true else {
            store.status = "⚠ \(reply["error"] as? String ?? "attach failed")"
            return
        }
        let record: [String: Any] = [
            "id": attachmentId, "patientId": stringField(patient, "id"), "kind": kind,
            "caption": url.lastPathComponent, "mime": mime, "bytes": data.count,
            "storage": "local-file", "storageKey": reply["value"] as? String ?? "",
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
        store.status = "File attached."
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
        guard !name.isEmpty, !ownerPhone.isEmpty else {
            store.status = "⚠ Patient name and owner phone are required."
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


struct AppointmentsView: View {
    @ObservedObject var store: VetCareStore
    @State private var patientQuery = ""
    @State private var whenText = ""
    @State private var durationText = "30"
    @State private var vetName = ""
    @State private var reason = ""
    @State private var clashWarning = ""
    @State private var clashAcked = false
    @State private var walkPatient = ""
    @State private var walkReason = ""

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                Text("Appointments").font(.title2).bold()
                let appointments = records(store.clinic, "appointments")
                    .sorted { stringField($0, "startsAt") < stringField($1, "startsAt") }
                Text("Waiting queue: \(appointments.filter { stringField($0, "status") == "checked_in" }.count) checked in")
                ForEach(appointments, id: \.idHash) { appointment in
                    VStack(alignment: .leading, spacing: 4) {
                        Text("\(stringField(appointment, "startsAt")) · \(patientName(store.clinic, patientId: stringField(appointment, "patientId"))) · \(stringField(appointment, "status")) · \(stringField(appointment, "vetName")) — \(stringField(appointment, "reason"))")
                        HStack {
                            ForEach(actions(for: stringField(appointment, "status")), id: \.to) { action in
                                Button(action.label) { transition(appointment, to: action.to) }
                                    .buttonStyle(.bordered)
                            }
                        }
                    }
                }
                Divider()
                Text("Book appointment").bold()
                TextField("Patient MRN or name", text: $patientQuery)
                TextField("Date/time (YYYY-MM-DD HH:MM, UTC)", text: $whenText)
                TextField("Duration (minutes)", text: $durationText)
                TextField("Veterinarian name", text: $vetName)
                TextField("Reason", text: $reason)
                if !clashWarning.isEmpty { Text(clashWarning) }
                Button("Book appointment", action: book).buttonStyle(.borderedProminent)
                Divider()
                Text("Walk-in (checked in now)").bold()
                TextField("Patient MRN or name", text: $walkPatient)
                TextField("Reason", text: $walkReason)
                Button("Walk in", action: walkIn).buttonStyle(.borderedProminent)
                Text("Lifecycle: booked → checked_in → in_consult → completed (cancelled/no_show exits).")
                    .font(.caption)
            }
            .padding()
        }
    }

    private func actions(for status: String) -> [(label: String, to: String)] {
        switch status {
        case "booked": return [("Check in", "checked_in"), ("Cancel", "cancelled")]
        case "checked_in": return [("Start visit", "in_consult"), ("No-show", "no_show")]
        case "in_consult": return [("Complete", "completed")]
        default: return []
        }
    }

    private func transition(_ appointment: [String: Any], to: String) {
        let action: [String: Any] = [
            "type": "appointment.transition",
            "appointmentId": stringField(appointment, "id"),
            "to": to,
        ]
        switch store.engine.applyClinicAction(action) {
        case .success(let value):
            if let document = value["document"] as? [String: Any] {
                store.clinic = document
                store.reload()
            }
            if let visitId = (value["result"] as? [String: Any])?["visitId"] as? String {
                store.pendingVisitId = visitId
                store.selectedTab = "visits"
                store.status = "Visit started — fill the encounter under Visits."
            } else {
                store.status = "Appointment → \(to)."
            }
        case .failure(let error):
            store.status = "⚠ \(error.localizedDescription)"
        }
    }

    private func walkIn() {
        guard let patient = findPatient(store.clinic, query: walkPatient) else {
            store.status = "⚠ No patient matches that MRN or name."
            return
        }
        let action: [String: Any] = [
            "type": "appointment.walkIn",
            "patientId": stringField(patient, "id"),
            "reason": walkReason,
        ]
        switch store.engine.applyClinicAction(action) {
        case .success(let value):
            if let document = value["document"] as? [String: Any] {
                store.clinic = document
                store.reload()
            }
            store.status = "Walk-in checked in (waiting queue)."
        case .failure(let error):
            store.status = "⚠ \(error.localizedDescription)"
        }
    }

    private func book() {
        guard let patient = findPatient(store.clinic, query: patientQuery) else {
            store.status = "⚠ No patient matches that MRN or name."
            return
        }
        let startsAt: String
        switch parseFormTime(whenText) {
        case .success(let parsed): startsAt = parsed
        case .failure(let error):
            store.status = "⚠ \(error.localizedDescription)"
            return
        }
        let action: [String: Any] = [
            "type": "appointment.book",
            "patientId": stringField(patient, "id"),
            "startsAt": startsAt,
            "durationMin": Int(durationText) ?? 30,
            "reason": reason,
            "vetName": vetName,
            "allowClash": clashAcked,
        ]
        switch store.engine.applyClinicAction(action) {
        case .success(let value):
            if let document = value["document"] as? [String: Any] {
                store.clinic = document
                store.reload()
            }
            clashAcked = false
            clashWarning = ""
            store.status = "Appointment booked."
        case .failure(let error):
            if error.localizedDescription.contains("appointment_clash") {
                clashAcked = true
                clashWarning = "⚠ \(error.localizedDescription) — tap Book again to book anyway."
            } else {
                store.status = "⚠ \(error.localizedDescription)"
            }
        }
    }
}


struct VisitsView: View {
    @ObservedObject var store: VetCareStore
    @State private var patientQuery = ""
    @State private var currentVisitId: String?
    @State private var cc = ""
    @State private var hx = ""
    @State private var peNotes = ""
    @State private var peWeight = ""
    @State private var peTemp = ""
    @State private var peHeartRate = ""
    @State private var peRespRate = ""
    @State private var assessmentNotes = ""
    @State private var plan = ""
    @State private var diagText = ""
    @State private var diagConfirmed = false
    @State private var diagnoses: [[String: Any]] = []
    @State private var txText = ""
    @State private var treatments: [[String: Any]] = []
    @State private var rxMed = ""
    @State private var rxDose = ""
    @State private var rxRoute = ""
    @State private var prescriptions: [[String: Any]] = []

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                Text("Visits").font(.title2).bold()
                ForEach(records(store.clinic, "visits"), id: \.idHash) { visit in
                    HStack {
                        Text("\(patientName(store.clinic, patientId: stringField(visit, "patientId"))) · \(stringField(visit, "openedAt")) — \(stringField(visit, "cc"))")
                        Spacer()
                        Button("Open") { open(visit) }
                    }
                }
                Divider()
                TextField("Patient MRN or name", text: $patientQuery)
                Button("Start visit for patient", action: startVisit).buttonStyle(.borderedProminent)
                Divider()
                Text("Encounter").bold()
                editor(title: "CC — chief complaint", text: $cc)
                editor(title: "Hx — history", text: $hx)
                HStack {
                    TextField("Weight kg", text: $peWeight)
                    TextField("Temp °C", text: $peTemp)
                    TextField("Heart rate", text: $peHeartRate)
                    TextField("Resp. rate", text: $peRespRate)
                }
                editor(title: "PE — examination notes", text: $peNotes)
                editor(title: "Assessment notes", text: $assessmentNotes)
                ForEach(diagnoses.indices, id: \.self) { index in
                    Text("• \(diagnoses[index]["text"] as? String ?? "") (\(diagnoses[index]["status"] as? String ?? "provisional"))")
                }
                HStack {
                    TextField("Diagnosis text", text: $diagText)
                    Toggle("Confirmed", isOn: $diagConfirmed)
                    Button("Add diagnosis", action: addDiagnosis)
                }
                ForEach(treatments.indices, id: \.self) { index in
                    Text("• \(treatments[index]["description"] as? String ?? "")")
                }
                HStack {
                    TextField("Treatment (TX)", text: $txText)
                    Button("Add treatment", action: addTreatment)
                }
                ForEach(prescriptions.indices, id: \.self) { index in
                    Text("• \(prescriptions[index]["medication"] as? String ?? "") \(prescriptions[index]["dose"] as? String ?? "") \(prescriptions[index]["route"] as? String ?? "")")
                }
                HStack {
                    TextField("Medication (RX)", text: $rxMed)
                    TextField("Dose", text: $rxDose)
                    TextField("Route", text: $rxRoute)
                    Button("Add prescription", action: addPrescription)
                }
                editor(title: "Plan", text: $plan)
                Button("Save encounter", action: saveEncounter).buttonStyle(.borderedProminent)
            }
            .padding()
        }
        .onChange(of: store.pendingVisitId) { _, newId in
            guard let newId,
                  let visit = records(store.clinic, "visits").first(where: { stringField($0, "id") == newId })
            else { return }
            open(visit)
        }
        .onAppear {
            if let pending = store.pendingVisitId,
               let visit = records(store.clinic, "visits").first(where: { stringField($0, "id") == pending }) {
                open(visit)
            }
        }
    }

    private func editor(title: String, text: Binding<String>) -> some View {
        VStack(alignment: .leading) {
            Text(title).font(.caption)
            TextEditor(text: text).frame(height: 64).border(Color.secondary.opacity(0.3))
        }
    }

    private func open(_ visit: [String: Any]) {
        currentVisitId = stringField(visit, "id")
        cc = stringField(visit, "cc")
        hx = stringField(visit, "hx")
        let pe = visit["pe"] as? [String: Any] ?? [:]
        peWeight = pe["weightKg"] as? String ?? ""
        peTemp = pe["tempC"] as? String ?? ""
        peHeartRate = pe["heartRate"] as? String ?? ""
        peRespRate = pe["respRate"] as? String ?? ""
        peNotes = pe["notes"] as? String ?? ""
        let assessment = visit["assessment"] as? [String: Any] ?? [:]
        assessmentNotes = assessment["notes"] as? String ?? ""
        diagnoses = assessment["diagnoses"] as? [[String: Any]] ?? []
        treatments = ((visit["tx"] as? [String: Any])?["items"] as? [[String: Any]]) ?? []
        prescriptions = ((visit["rx"] as? [String: Any])?["items"] as? [[String: Any]]) ?? []
        plan = ((visit["plan"] as? [String: Any])?["text"] as? String) ?? ""
    }

    private func startVisit() {
        guard let patient = findPatient(store.clinic, query: patientQuery) else {
            store.status = "⚠ No patient matches that MRN or name."
            return
        }
        let action: [String: Any] = ["type": "visit.start", "patientId": stringField(patient, "id")]
        switch store.engine.applyClinicAction(action) {
        case .success(let value):
            if let document = value["document"] as? [String: Any] {
                store.clinic = document
                store.reload()
            }
            let visitId = (value["result"] as? [String: Any])?["visitId"] as? String ?? ""
            if let visit = records(store.clinic, "visits").first(where: { stringField($0, "id") == visitId }) {
                open(visit)
            }
            if !visitId.isEmpty { store.pendingVisitId = visitId }
            store.status = "Visit started — fill the encounter below and Save."
        case .failure(let error):
            store.status = "⚠ \(error.localizedDescription)"
        }
    }

    private func addDiagnosis() {
        guard !diagText.isEmpty else { return }
        diagnoses.append([
            "id": UUID().uuidString, "text": diagText,
            "status": diagConfirmed ? "confirmed" : "provisional",
        ])
        diagText = ""
    }

    private func addTreatment() {
        guard !txText.isEmpty else { return }
        treatments.append(["id": UUID().uuidString, "description": txText])
        txText = ""
    }

    private func addPrescription() {
        guard !rxMed.isEmpty else { return }
        prescriptions.append([
            "id": UUID().uuidString, "medication": rxMed, "dose": rxDose,
            "route": rxRoute, "frequency": "", "duration": "",
        ])
        rxMed = ""; rxDose = ""; rxRoute = ""
    }

    private func saveEncounter() {
        guard let visitId = currentVisitId else {
            store.status = "⚠ Start or open a visit first."
            return
        }
        let patch: [String: Any] = [
            "cc": cc,
            "hx": hx,
            "pe": [
                "weightKg": peWeight, "tempC": peTemp, "heartRate": peHeartRate,
                "respRate": peRespRate, "notes": peNotes,
            ],
            "assessment": ["notes": assessmentNotes, "diagnoses": diagnoses],
            "tx": ["items": treatments],
            "rx": ["items": prescriptions],
            "plan": ["text": plan],
        ]
        let action: [String: Any] = [
            "type": "visit.update",
            "visitId": visitId,
            "patch": patch,
        ]
        switch store.engine.applyClinicAction(action) {
        case .success(let value):
            if let document = value["document"] as? [String: Any] {
                store.clinic = document
                store.reload()
            }
            store.status = "Encounter saved."
        case .failure(let error):
            store.status = "⚠ \(error.localizedDescription)"
        }
    }
}


struct PharmacyView: View {
    @ObservedObject var store: VetCareStore
    @State private var productName = ""
    @State private var sku = ""
    @State private var unit = ""
    @State private var buyText = ""
    @State private var sellText = ""
    @State private var receiveIndex = 0
    @State private var sellIndex = 0
    @State private var supplierName = ""
    @State private var batchNumber = ""
    @State private var expiry = ""
    @State private var receiveQty = ""
    @State private var unitCostText = ""
    @State private var sellKindIndex = 0
    @State private var sellQty = ""
    @State private var adjIndex = 0
    @State private var adjDelta = ""
    @State private var adjReason = ""

    private var products: [[String: Any]] { records(store.pharmacy, "products") }

    private func stockOf(_ productId: String) -> Double {
        records(store.pharmacy, "batches")
            .filter { stringField($0, "productId") == productId }
            .reduce(0) { partial, batch in
                // Display only: a failed quantity call shows 0 here; the
                // adjust/dispense paths surface the error instead.
                switch store.engine.batchQuantity(pharmacy: store.pharmacy, batchId: stringField(batch, "id")) {
                case .success(let quantity): return partial + quantity
                case .failure: return partial
                }
            }
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                Text("Pharmacy").font(.title2).bold()
                ForEach(products, id: \.idHash) { product in
                    let stock = stockOf(stringField(product, "id"))
                    let minimum = (product["minimumStock"] as? NSNumber)?.intValue ?? 0
                    Text("\(stringField(product, "name")) · SKU \(stringField(product, "sku")) · stock \(stock) \(stringField(product, "unit"))\(stock <= Double(minimum) ? " · low stock" : "")")
                }
                Divider()
                Text("Add product").bold()
                TextField("Product name", text: $productName)
                TextField("SKU", text: $sku)
                TextField("Unit (bottle, tablet, …)", text: $unit)
                TextField("Purchase price (THB)", text: $buyText)
                TextField("Selling price (THB)", text: $sellText)
                Button("Add product", action: addProduct).buttonStyle(.borderedProminent)

                Divider()
                Text("Receive stock (batch + ledger movement)").bold()
                productPicker(title: "Product", selection: $receiveIndex)
                TextField("Supplier name", text: $supplierName)
                TextField("Batch / lot number", text: $batchNumber)
                TextField("Expiry (YYYY-MM, optional)", text: $expiry)
                TextField("Quantity", text: $receiveQty)
                TextField("Unit cost (THB)", text: $unitCostText)
                Button("Receive stock", action: receiveStock).buttonStyle(.borderedProminent)

                Divider()
                Text("Sell / dispense (FEFO)").bold()
                productPicker(title: "Product", selection: $sellIndex)
                Picker("Kind", selection: $sellKindIndex) {
                    Text("Retail sale").tag(0)
                    Text("Clinical dispensing").tag(1)
                }
                .pickerStyle(.segmented)
                TextField("Quantity", text: $sellQty)
                Button("Sell / dispense", action: sellStock).buttonStyle(.borderedProminent)
                Divider()
                Text("Adjust stock").bold()
                let batches = records(store.pharmacy, "batches")
                if !batches.isEmpty {
                    Picker("Batch", selection: $adjIndex) {
                        ForEach(batches.indices, id: \.self) { index in
                            let batch = batches[index]
                            let productName = products.first { stringField($0, "id") == stringField(batch, "productId") }.map { stringField($0, "name") } ?? ""
                            Text("\(productName) · batch \(stringField(batch, "batchNumber"))").tag(index)
                        }
                    }
                    TextField("Quantity delta (e.g. -2 or 5)", text: $adjDelta)
                    TextField("Reason", text: $adjReason)
                    Button("Adjust stock", action: adjustStock).buttonStyle(.borderedProminent)
                }
            }
            .padding()
        }
    }

    private func productPicker(title: String, selection: Binding<Int>) -> some View {
        Picker(title, selection: selection) {
            ForEach(products.indices, id: \.self) { index in
                Text(stringField(products[index], "name")).tag(index)
            }
        }
    }

    private func addProduct() {
        let buy: Int
        let sell: Int
        switch (bahtToMinor(buyText), bahtToMinor(sellText)) {
        case (.success(let b), .success(let s)): buy = b; sell = s
        case (.failure(let error), _), (_, .failure(let error)):
            store.status = "⚠ \(error.localizedDescription)"
            return
        }
        let action: [String: Any] = [
            "type": "product.create",
            "product": [
                "name": productName, "sku": sku, "unit": unit,
                "purchasePriceMinor": buy, "sellingPriceMinor": sell,
            ],
        ]
        applyPharmacy(action, successMessage: "Product added.")
    }

    private func applyPharmacy(_ action: [String: Any], successMessage: String) {
        switch store.engine.applyPharmacyAction(action) {
        case .success(let value):
            if let document = value["document"] as? [String: Any] {
                store.pharmacy = document
                store.reload()
            }
            store.status = successMessage
        case .failure(let error):
            store.status = "⚠ \(error.localizedDescription)"
        }
    }

    private func receiveStock() {
        guard products.indices.contains(receiveIndex) else {
            store.status = "⚠ Add a product first."
            return
        }
        let product = products[receiveIndex]
        guard let quantity = Double(receiveQty), quantity > 0 else {
            store.status = "⚠ Quantity must be a positive number."
            return
        }
        let unitCost: Int
        switch bahtToMinor(unitCostText) {
        case .success(let value): unitCost = value
        case .failure(let error):
            store.status = "⚠ \(error.localizedDescription)"
            return
        }
        var line: [String: Any] = [
            "productId": stringField(product, "id"),
            "batchNumber": batchNumber,
            "quantity": quantity,
            "unitCostMinor": unitCost,
        ]
        if !expiry.isEmpty { line["expiryDate"] = expiry }
        let action: [String: Any] = [
            "type": "purchase.receive",
            "supplierName": supplierName,
            "lines": [line],
        ]
        applyPharmacy(action, successMessage: "Stock received (FEFO batch created).")
    }

    private func adjustStock() {
        let batches = records(store.pharmacy, "batches")
        guard batches.indices.contains(adjIndex) else {
            store.status = "⚠ Receive stock into a batch first."
            return
        }
        let batch = batches[adjIndex]
        guard let delta = Double(adjDelta) else {
            store.status = "⚠ Delta must be a number."
            return
        }
        let action: [String: Any] = [
            "type": "stock.adjust",
            "batchId": stringField(batch, "id"),
            "delta": delta,
            "reason": adjReason,
        ]
        applyPharmacy(action, successMessage: "Stock adjusted.")
    }

    private func sellStock() {
        guard products.indices.contains(sellIndex) else {
            store.status = "⚠ Add a product first."
            return
        }
        let product = products[sellIndex]
        guard let quantity = Double(sellQty), quantity > 0 else {
            store.status = "⚠ Quantity must be a positive number."
            return
        }
        let action: [String: Any] = [
            "type": "sale.dispense",
            "productId": stringField(product, "id"),
            "quantity": quantity,
            "kind": sellKindIndex == 0 ? "sale" : "dispensing",
        ]
        applyPharmacy(action, successMessage: "Stock moved (FEFO batches consumed).")
    }
}


struct SettingsView: View {
    @ObservedObject var store: VetCareStore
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

    var body: some View {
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

extension Dictionary where Key == String {
    /// Stable-ish identity for ForEach lists of JSON records.
    var idHash: String { self["id"] as? String ?? "" }
}

/// Cross-platform decoded-photo view (UIKit on iOS, AppKit on macOS).
struct PhotoImageView: View {
    let data: Data

    var body: some View {
        #if os(iOS)
        if let image = UIImage(data: data) {
            Image(uiImage: image).resizable().scaledToFit()
        }
        #else
        if let image = NSImage(data: data) {
            Image(nsImage: image).resizable().scaledToFit()
        }
        #endif
    }
}
