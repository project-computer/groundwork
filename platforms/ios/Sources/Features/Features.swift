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

    private func deleteAttachment(_ attachment: [String: Any]) {
        let key = stringField(attachment, "storageKey")
        if !key.isEmpty { store.engine.call("deletePhoto", payload: ["key": key]) }
        store.engine.call("deletePhoto", payload: ["key": stringField(attachment, "id")])
        var attachments = records(store.clinic, "attachments")
        attachments.removeAll { stringField($0, "id") == stringField(attachment, "id") }
        setRecords(&store.clinic, "attachments", attachments)
        addAudit(&store.clinic, action: "attachment.remove", entityType: "Attachment", entityId: stringField(attachment, "id"), summary: "Removed attachment")
        store.saveClinic()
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
        var attachments = records(store.clinic, "attachments")
        attachments.append([
            "id": attachmentId, "patientId": stringField(patient, "id"), "kind": kind,
            "caption": url.lastPathComponent, "mime": mime, "bytes": data.count,
            "storage": "local-file", "storageKey": reply["value"] as? String ?? "",
            "createdAt": nowISO(),
        ])
        setRecords(&store.clinic, "attachments", attachments)
        addAudit(&store.clinic, action: "attachment.add", entityType: "Attachment", entityId: attachmentId, summary: "Attached a file")
        store.saveClinic()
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
        var visits = records(store.clinic, "visits")
        guard let index = visits.firstIndex(where: { stringField($0, "id") == visitId }) else {
            store.status = "⚠ The current visit no longer exists."
            return
        }
        var visit = visits[index]
        visit["cc"] = cc
        visit["hx"] = hx
        visit["pe"] = [
            "weightKg": peWeight, "tempC": peTemp, "heartRate": peHeartRate,
            "respRate": peRespRate, "notes": peNotes,
        ]
        visit["assessment"] = ["notes": assessmentNotes, "diagnoses": diagnoses]
        visit["tx"] = ["items": treatments]
        visit["rx"] = ["items": prescriptions]
        var planObject = visit["plan"] as? [String: Any] ?? [:]
        planObject["text"] = plan
        visit["plan"] = planObject
        visit["version"] = ((visit["version"] as? Int) ?? 1) + 1
        visits[index] = visit
        setRecords(&store.clinic, "visits", visits)
        store.saveClinic()
        store.status = "Encounter saved."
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
        let productId = UUID().uuidString
        var items = products
        items.append([
            "id": productId, "name": productName, "sku": sku,
            "category": "general_retail", "type": "retail", "regulatory": "unclassified",
            "unit": unit, "purchasePriceMinor": buy, "sellingPriceMinor": sell,
            "trackBatches": true, "trackExpiry": true, "minimumStock": 0, "version": 1,
        ])
        setRecords(&store.pharmacy, "products", items)
        addAudit(&store.pharmacy, action: "product.create", entityType: "Product", entityId: productId, summary: "Added product")
        store.savePharmacy()
        store.status = "Product added."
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
        var suppliers = records(store.pharmacy, "suppliers")
        var supplierId = ""
        if !supplierName.isEmpty {
            if let existing = suppliers.first(where: { stringField($0, "name") == supplierName }) {
                supplierId = stringField(existing, "id")
            } else {
                supplierId = UUID().uuidString
                suppliers.append(["id": supplierId, "name": supplierName, "version": 1])
                setRecords(&store.pharmacy, "suppliers", suppliers)
            }
        }
        let purchaseId = UUID().uuidString
        let batchId = UUID().uuidString
        var batch: [String: Any] = [
            "id": batchId, "productId": stringField(product, "id"), "batchNumber": batchNumber,
            "receivedAt": nowISO(), "unitCostMinor": unitCost, "purchaseId": purchaseId, "version": 1,
        ]
        if !expiry.isEmpty { batch["expiryDate"] = expiry }
        var batches = records(store.pharmacy, "batches")
        batches.append(batch)
        setRecords(&store.pharmacy, "batches", batches)
        var purchases = records(store.pharmacy, "purchases")
        purchases.append([
            "id": purchaseId, "supplierId": supplierId, "invoiceNumber": "", "receivedAt": nowISO(),
            "lines": [[
                "productId": stringField(product, "id"), "batchId": batchId,
                "quantity": quantity, "unitCostMinor": unitCost,
            ]],
            "version": 1,
        ])
        setRecords(&store.pharmacy, "purchases", purchases)
        var movements = records(store.pharmacy, "stockMovements")
        movements.append([
            "id": UUID().uuidString, "productId": stringField(product, "id"), "batchId": batchId,
            "type": "purchase_received", "quantityDelta": quantity, "occurredAt": nowISO(),
            "sourceType": "purchase", "sourceId": purchaseId, "version": 1,
        ])
        setRecords(&store.pharmacy, "stockMovements", movements)
        addAudit(&store.pharmacy, action: "purchase.receive", entityType: "Purchase", entityId: purchaseId, summary: "Received stock")
        store.savePharmacy()
        store.status = "Stock received (FEFO batch created)."
    }

    private func adjustStock() {
        let batches = records(store.pharmacy, "batches")
        guard batches.indices.contains(adjIndex) else {
            store.status = "⚠ Receive stock into a batch first."
            return
        }
        let batch = batches[adjIndex]
        let batchId = stringField(batch, "id")
        guard let delta = Double(adjDelta) else {
            store.status = "⚠ Delta must be a number."
            return
        }
        let current: Double
        switch store.engine.batchQuantity(pharmacy: store.pharmacy, batchId: batchId) {
        case .success(let quantity): current = quantity
        case .failure(let error):
            store.status = "⚠ \(error.localizedDescription)"
            return
        }
        if current + delta < 0 {
            store.status = "⚠ Adjustment would drive this batch below zero."
            return
        }
        let movementId = UUID().uuidString
        var movements = records(store.pharmacy, "stockMovements")
        movements.append([
            "id": movementId, "productId": stringField(batch, "productId"), "batchId": batchId,
            "type": "stock_count", "quantityDelta": delta, "occurredAt": nowISO(),
            "sourceType": "adjustment", "sourceId": movementId, "reason": adjReason, "version": 1,
        ])
        setRecords(&store.pharmacy, "stockMovements", movements)
        addAudit(&store.pharmacy, action: "stock.adjust", entityType: "Batch", entityId: batchId, summary: "Adjusted stock")
        store.savePharmacy()
        store.status = "Stock adjusted."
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
        let allocations: [[String: Any]]
        switch store.engine.allocateFefo(pharmacy: store.pharmacy, productId: stringField(product, "id"), quantity: quantity) {
        case .success(let value): allocations = value
        case .failure(let error):
            store.status = "⚠ \(error.localizedDescription)"
            return
        }
        let (movementType, sourceType) = sellKindIndex == 0
            ? ("retail_sale", "sale")
            : ("clinical_dispensing", "dispensing")
        let sourceId = UUID().uuidString
        var movements = records(store.pharmacy, "stockMovements")
        for allocation in allocations {
            movements.append([
                "id": UUID().uuidString,
                "productId": stringField(product, "id"),
                "batchId": allocation["batchId"] as? String ?? "",
                "type": movementType,
                "quantityDelta": -(allocation["quantity"] as? Double ?? 0),
                "occurredAt": nowISO(),
                "sourceType": sourceType,
                "sourceId": sourceId,
                "version": 1,
            ])
        }
        setRecords(&store.pharmacy, "stockMovements", movements)
        addAudit(&store.pharmacy, action: "stock.dispense", entityType: "Product", entityId: stringField(product, "id"), summary: "Sold/dispensed stock")
        store.savePharmacy()
        store.status = "Stock moved (FEFO batches consumed)."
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
    @State private var syncBaseVersion = 0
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
                Text("Synchronization (server/)").bold()
                Text("Share one clinic document between devices. Stored on this device only.")
                TextField("Server URL", text: $syncUrl)
                TextField("Token (administrator or device)", text: $syncToken)
                TextField("Clinic ID", text: $syncClinicId)
                TextField("Device ID", text: $syncDeviceId)
                TextField("Device name", text: $syncDeviceName)
                Button("Save sync settings") {
                    persistSync()
                    store.status = "Sync settings saved on this device."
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
                syncBaseVersion = (saved["baseVersion"] as? NSNumber)?.intValue ?? 0
            } else {
                syncClinicId = stringField(store.clinic["clinic"] as? [String: Any] ?? [:], "id")
                syncDeviceId = UUID().uuidString
            }
        }
    }

    private func syncConfig() -> [String: Any] {
        [
            "baseUrl": syncUrl, "token": syncToken, "clinicId": syncClinicId,
            "deviceId": syncDeviceId, "deviceName": syncDeviceName,
        ]
    }

    private func persistSync() {
        var saved = syncConfig()
        saved["baseVersion"] = syncBaseVersion
        let file = store.dataDirectory.appendingPathComponent("sync-state.json")
        if let data = try? JSONSerialization.data(withJSONObject: saved) {
            try? data.write(to: file)
        }
    }

    private func registerDeviceSync() {
        let config = syncConfig()
        Task.detached {
            let result = store.engine.syncRegisterDevice(config: config)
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
        let baseVersion = syncBaseVersion
        let document = store.clinic
        let requestId = UUID().uuidString
        Task.detached {
            let result = store.engine.syncPush(config: config, baseVersion: baseVersion, requestId: requestId, document: document)
            await MainActor.run {
                switch result {
                case .success(let value):
                    if let version = value["version"] as? NSNumber {
                        syncBaseVersion = version.intValue
                        persistSync()
                    }
                    store.status = "Pushed to the sync server."
                case .failure(let error):
                    store.status = "⚠ \(error.localizedDescription)"
                }
            }
        }
    }

    private func pullSync() {
        let config = syncConfig()
        Task.detached {
            let result = store.engine.syncPull(config: config, since: 0)
            await MainActor.run {
                switch result {
                case .success(let value):
                    guard let document = value["document"] as? [String: Any] else {
                        store.status = "⚠ The server reply carries no document."
                        return
                    }
                    if let version = value["version"] as? NSNumber {
                        syncBaseVersion = version.intValue
                        persistSync()
                    }
                    store.clinic = document
                    store.saveClinic()
                    store.status = "Server copy applied."
                case .failure(let error):
                    store.status = "⚠ \(error.localizedDescription)"
                }
            }
        }
    }

    private func importCsvFile(at url: URL) {
        let document = store.clinic
        let source = url.lastPathComponent
        Task.detached {
            let accessing = url.startAccessingSecurityScopedResource()
            let text = try? String(contentsOf: url, encoding: .utf8)
            if accessing { url.stopAccessingSecurityScopedResource() }
            guard let text else {
                await MainActor.run { store.status = "⚠ could not read the selected file" }
                return
            }
            let result = store.engine.importCsv(document: document, text: text, source: source)
            await MainActor.run {
                switch result {
                case .success(let (newDocument, report)):
                    store.clinic = newDocument
                    store.saveClinic()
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
        var clinicRecord = store.clinic["clinic"] as? [String: Any] ?? [:]
        clinicRecord["name"] = name
        clinicRecord["address"] = address
        clinicRecord["phone"] = phone
        clinicRecord["email"] = email
        clinicRecord["setupComplete"] = true
        store.clinic["clinic"] = clinicRecord
        var pharmacyRecord = store.pharmacy["pharmacy"] as? [String: Any] ?? [:]
        pharmacyRecord["name"] = pharmacyName
        pharmacyRecord["setupComplete"] = true
        store.pharmacy["pharmacy"] = pharmacyRecord
        addAudit(&store.clinic, action: "clinic.update", entityType: "Clinic", entityId: "clinic", summary: "Updated clinic profile")
        store.saveClinic()
        store.savePharmacy()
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
