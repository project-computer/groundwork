import SwiftUI

public struct VisitsView: View {
    @ObservedObject var store: VetCareStore

    public init(store: VetCareStore) { self.store = store }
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
    @State private var showReview = false

    public var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                Text("Visits").font(.custom(VetCareFont.bold, size: 22, relativeTo: .title2))
                ForEach(records(store.clinic, "visits"), id: \.idHash) { visit in
                    HStack {
                        Text("\(patientName(store.clinic, patientId: stringField(visit, "patientId"))) · \(stringField(visit, "openedAt")) — \(stringField(visit, "cc"))")
                        Spacer()
                        Button("Open") { open(visit) }
                    }.vetCardRow()
                }
                SectionCard("Start visit") {
                TextField("Patient MRN or name", text: $patientQuery)
                Button("Start visit for patient", action: startVisit).buttonStyle(.borderedProminent)
                }
                SectionCard("Encounter — CC · Hx · PE · Assessment · TX · RX · Plan") {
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
                Button("Review summary") {
                    guard currentVisitId != nil else {
                        store.status = "⚠ Start or open a visit first."
                        return
                    }
                    showReview = true
                }
                .buttonStyle(.bordered)
                }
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
        .sheet(isPresented: $showReview) {
            VStack(alignment: .leading, spacing: 12) {
                Text("Visit summary").font(.custom(VetCareFont.bold, size: 20, relativeTo: .headline))
                ScrollView {
                    Text(reviewSummary())
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .textSelection(.enabled)
                }
                Button("Close") { showReview = false }.buttonStyle(.bordered)
            }
            .padding()
            .frame(minWidth: 420, minHeight: 360)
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

    /// Printable visit summary from the encounter editor state
    /// (web "Visit review" dialog parity; mirrors the Android/Linux text).
    private func reviewSummary() -> String {
        guard let visitId = currentVisitId,
              let visit = records(store.clinic, "visits").first(where: { stringField($0, "id") == visitId })
        else { return "" }
        let patient = records(store.clinic, "patients")
            .first { stringField($0, "id") == stringField(visit, "patientId") }
        var lines: [String] = []
        lines.append("\(patient.map { stringField($0, "name") } ?? "") · \(patient.map { stringField($0, "mrn") } ?? "") · \(patient.map { stringField($0, "species") } ?? "")")
        lines.append(stringField(visit, "openedAt"))
        lines.append("")
        lines.append("CC: \(cc)")
        lines.append("Hx: \(hx)")
        var vitals: [String] = []
        if !peWeight.isEmpty { vitals.append("Wt \(peWeight) kg") }
        if !peTemp.isEmpty { vitals.append("Temp \(peTemp) °C") }
        if !peHeartRate.isEmpty { vitals.append("HR \(peHeartRate)") }
        if !peRespRate.isEmpty { vitals.append("RR \(peRespRate)") }
        if !vitals.isEmpty { lines.append("PE vitals: \(vitals.joined(separator: " · "))") }
        if !peNotes.isEmpty { lines.append("PE notes: \(peNotes)") }
        if !assessmentNotes.isEmpty { lines.append("Assessment: \(assessmentNotes)") }
        for diagnosis in diagnoses {
            lines.append("Diagnosis (\(diagnosis["status"] as? String ?? "provisional")): \(diagnosis["text"] as? String ?? "")")
        }
        for treatment in treatments {
            lines.append("TX: \(treatment["description"] as? String ?? "")")
        }
        for prescription in prescriptions {
            lines.append("RX: \(prescription["medication"] as? String ?? "") \(prescription["dose"] as? String ?? "") \(prescription["route"] as? String ?? "")")
        }
        if !plan.isEmpty { lines.append("Plan: \(plan)") }
        return lines.joined(separator: "\n")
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


