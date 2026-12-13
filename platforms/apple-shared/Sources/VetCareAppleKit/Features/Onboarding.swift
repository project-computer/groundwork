import SwiftUI

public struct OnboardingView: View {
    @ObservedObject var store: VetCareStore

    public init(store: VetCareStore) { self.store = store }
    @State private var name = ""
    @State private var timezone = "Asia/Bangkok"
    @State private var pharmacyName = ""

    public var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            SectionCard {
            Text("Welcome to VetCare").font(.custom(VetCareFont.bold, size: 22, relativeTo: .title2))
            Text("Name your clinic to create the local store. Everything stays on this device.")
            TextField("Clinic name", text: $name)
            TextField("Timezone (e.g. Asia/Bangkok)", text: $timezone)
            TextField("Pharmacy name (optional)", text: $pharmacyName)
            if !store.status.isEmpty { Text(store.status) }
            Button("Create clinic") {
                store.createClinic(name: name, timezone: timezone, pharmacyName: pharmacyName)
            }
            .buttonStyle(.borderedProminent)
            }
            Spacer()
        }
        .padding()
    }
}

