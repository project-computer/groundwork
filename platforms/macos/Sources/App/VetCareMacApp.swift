import SwiftUI
import VetCareAppleKit

private enum Section: String, CaseIterable, Identifiable {
    case patients = "Patients"
    case appointments = "Appointments"
    case visits = "Visits"
    case pharmacy = "Pharmacy"
    case settings = "Settings"

    var id: String { rawValue }

    var symbol: String {
        switch self {
        case .patients: return "person.2"
        case .appointments: return "calendar"
        case .visits: return "stethoscope"
        case .pharmacy: return "pills"
        case .settings: return "gear"
        }
    }
}

@main
struct VetCareMacApp: App {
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
        .windowResizability(.contentMinSize)
        .commands {
            CommandGroup(replacing: .appSettings) {
                Button("Settings") {
                    // The Settings section is a sidebar destination.
                }
                .keyboardShortcut(",", modifiers: .command)
            }
        }
    }
}

private struct RootView: View {
    @EnvironmentObject private var store: VetCareStore
    @State private var section: Section = .patients

    var body: some View {
        Group {
            if store.setupComplete {
                NavigationSplitView {
                    List(Section.allCases, selection: $section) { item in
                        Label(item.rawValue, systemImage: item.symbol).tag(item)
                    }
                    .navigationTitle("VetCare")
                } detail: {
                    detail
                }
                .frame(minWidth: 760, minHeight: 520)
            } else {
                OnboardingView(store: store)
            }
        }
        .vetCareChrome()
        .onChange(of: store.selectedTab) { _, tab in
            if tab == "visits" { section = .visits }
        }
        .overlay(alignment: .bottom) {
            if !store.status.isEmpty {
                Text(store.status).font(.caption).padding(8)
            }
        }
    }

    @ViewBuilder
    private var detail: some View {
        switch section {
        case .patients: PatientsView(store: store)
        case .appointments: AppointmentsView(store: store)
        case .visits: VisitsView(store: store)
        case .pharmacy: PharmacyView(store: store)
        case .settings: SettingsView(store: store)
        }
    }
}
