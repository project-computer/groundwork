import SwiftUI
import VetCareAppleKit

@main
struct VetCareIOSApp: App {
    @StateObject private var store: VetCareStore = {
        let support = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first!
        let dataDir = support.appendingPathComponent("com.vetclinic.desktop", isDirectory: true)
        let engine = try! VetCareEngine(dataDirectory: dataDir)
        return VetCareStore(engine: engine, dataDirectory: dataDir)
    }()

    var body: some Scene {
        WindowGroup {
            RootView().environmentObject(store)
        }
    }
}

private struct RootView: View {
    @EnvironmentObject private var store: VetCareStore

    var body: some View {
        Group {
            if store.setupComplete {
                TabView(selection: $store.selectedTab) {
                    NavigationStack { PatientsView(store: store) }
                        .tabItem { Label("Patients", systemImage: "person.2") }
                        .tag("patients")
                    NavigationStack { AppointmentsView(store: store) }
                        .tabItem { Label("Appointments", systemImage: "calendar") }
                        .tag("appointments")
                    NavigationStack { VisitsView(store: store) }
                        .tabItem { Label("Visits", systemImage: "stethoscope") }
                        .tag("visits")
                    NavigationStack { PharmacyView(store: store) }
                        .tabItem { Label("Pharmacy", systemImage: "pills") }
                        .tag("pharmacy")
                    NavigationStack { SettingsView(store: store) }
                        .tabItem { Label("Settings", systemImage: "gear") }
                        .tag("settings")
                }
            } else {
                OnboardingView(store: store)
            }
        }
        .vetCareChrome()
        .overlay(alignment: .bottom) {
            if !store.status.isEmpty {
                Text(store.status)
                    .font(.caption)
                    .padding(8)
            }
        }
    }
}
