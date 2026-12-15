import SwiftUI

public struct AppointmentsView: View {
    @ObservedObject var store: VetCareStore

    public init(store: VetCareStore) { self.store = store }
    @State private var patientQuery = ""
    @State private var whenText = ""
    @State private var durationText = "30"
    @State private var vetName = ""
    @State private var reason = ""
    @State private var clashWarning = ""
    @State private var clashAcked = false
    @State private var walkPatient = ""
    @State private var walkReason = ""
    @State private var dayOffset = 0

    public var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                Text("Appointments").font(.custom(VetCareFont.bold, size: 22, relativeTo: .title2))
                let appointments = records(store.clinic, "appointments")
                    .sorted { stringField($0, "startsAt") < stringField($1, "startsAt") }
                let selectedDay = clinicToday(offsetDays: dayOffset)
                let dayAppointments = appointments.filter { clinicDayOf(stringField($0, "startsAt")) == selectedDay }
                Text("Waiting queue: \(dayAppointments.filter { stringField($0, "status") == "checked_in" }.count) checked in on \(selectedDay)")
                HStack {
                    Button("◀ Prev") { dayOffset -= 1 }.buttonStyle(.bordered)
                    Text(selectedDay)
                    Button("Next ▶") { dayOffset += 1 }.buttonStyle(.bordered)
                    Button("Today") { dayOffset = 0 }.buttonStyle(.bordered)
                }
                ForEach(dayAppointments, id: \.idHash) { appointment in
                    VStack(alignment: .leading, spacing: 4) {
                        Text("\(stringField(appointment, "startsAt")) · \(patientName(store.clinic, patientId: stringField(appointment, "patientId"))) · \(stringField(appointment, "status")) · \(stringField(appointment, "vetName")) — \(stringField(appointment, "reason"))")
                        HStack {
                            ForEach(actions(for: stringField(appointment, "status")), id: \.to) { action in
                                Button(action.label) { transition(appointment, to: action.to) }
                                    .buttonStyle(.bordered)
                            }
                        }
                    }.vetCardRow()
                }
                SectionCard("Book appointment") {
                TextField("Patient MRN or name", text: $patientQuery)
                TextField("Date/time (YYYY-MM-DD HH:MM, UTC)", text: $whenText)
                TextField("Duration (minutes)", text: $durationText)
                TextField("Veterinarian name", text: $vetName)
                TextField("Reason", text: $reason)
                if !clashWarning.isEmpty { Text(clashWarning) }
                Button("Book appointment", action: book).buttonStyle(.borderedProminent)
                }
                SectionCard("Walk-in") {
                TextField("Patient MRN or name", text: $walkPatient)
                TextField("Reason", text: $walkReason)
                Button("Walk in", action: walkIn).buttonStyle(.borderedProminent)
                }
                Text("Lifecycle: booked → checked_in → in_consult → completed (cancelled/no_show exits).")
                    .font(.caption)
            }
            .padding()
        }
    }

    private func actions(for status: String) -> [(label: String, to: String)] {
        switch status {
        case "booked": return [("Check in", "checked_in"), ("Cancel", "cancelled"), ("No-show", "no_show")]
        case "checked_in": return [("Start visit", "in_consult"), ("Cancel", "cancelled"), ("No-show", "no_show")]
        case "in_consult": return [("Complete", "completed"), ("Cancel", "cancelled")]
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


