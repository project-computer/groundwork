import SwiftUI

let speciesOptions = ["Dog", "Cat", "Rabbit", "Bird", "Other"]
let sexOptions = ["Male", "Female", "Male (neutered)", "Female (spayed)", "Unknown"]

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

/// Web-parity chrome (tokens from contracts/design/tokens.json via the
/// generated VetCareTokens): dynamic light/dark token colors, the
/// bundled LINE Seed Sans TH family, and the muted-green tint the
/// web app uses for its primary actions.
extension Color {
    /// Dynamic light/dark color built from generated token colors.
    static func vetcare(light: Color, dark: Color) -> Color {
        var lightEnv = EnvironmentValues()
        lightEnv.colorScheme = .light
        var darkEnv = EnvironmentValues()
        darkEnv.colorScheme = .dark
        let lightResolved = light.resolve(in: lightEnv)
        let darkResolved = dark.resolve(in: darkEnv)
        #if os(iOS)
        return Color(UIColor(dynamicProvider: { traits in
            let resolved = traits.userInterfaceStyle == .dark ? darkResolved : lightResolved
            return UIColor(
                red: CGFloat(resolved.red), green: CGFloat(resolved.green),
                blue: CGFloat(resolved.blue), alpha: CGFloat(resolved.opacity))
        }))
        #else
        return Color(NSColor(name: nil, dynamicProvider: { appearance in
            let isDark = appearance.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua
            let resolved = isDark ? darkResolved : lightResolved
            return NSColor(
                red: CGFloat(resolved.red), green: CGFloat(resolved.green),
                blue: CGFloat(resolved.blue), alpha: CGFloat(resolved.opacity))
        }))
        #endif
    }

    static var vetcareBackground: Color { .vetcare(light: VetCareTokens.backgroundLight, dark: VetCareTokens.backgroundDark) }
    static var vetcareSurface: Color { .vetcare(light: VetCareTokens.surfaceLight, dark: VetCareTokens.surfaceDark) }
    static var vetcareOnSurface: Color { .vetcare(light: VetCareTokens.onsurfaceLight, dark: VetCareTokens.onsurfaceDark) }
    static var vetcareOutline: Color { .vetcare(light: VetCareTokens.outlineLight, dark: VetCareTokens.outlineDark) }
    static var vetcareAccent: Color { .vetcare(light: VetCareTokens.accentLight, dark: VetCareTokens.accentDark) }
    static var vetcarePrimary: Color { .vetcare(light: VetCareTokens.primaryLight, dark: VetCareTokens.primaryDark) }
}

/// PostScript names of the bundled LINE Seed Sans TH TTFs
/// (contracts/design/fonts, registered via UIAppFonts in each app).
enum VetCareFont {
    static let regular = "LINESeedSansTH-Regular"
    static let bold = "LINESeedSansTH-Bold"
}

/// Web-style card section: surface background, hairline outline,
/// 10pt radius, semibold title — mirrors the web app's Panel/Card.
struct SectionCard<Content: View>: View {
    let title: String?
    @ViewBuilder let content: () -> Content

    init(_ title: String? = nil, @ViewBuilder content: @escaping () -> Content) {
        self.title = title
        self.content = content
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            if let title {
                Text(title)
                    .font(.custom(VetCareFont.bold, size: 17, relativeTo: .headline))
                    .foregroundStyle(Color.vetcareOnSurface)
            }
            content()
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color.vetcareSurface, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
        .overlay {
            RoundedRectangle(cornerRadius: 10, style: .continuous)
                .strokeBorder(Color.vetcareOutline, lineWidth: 1)
        }
    }
}

private struct VetCareChromeModifier: ViewModifier {
    func body(content: Content) -> some View {
        content
            .font(.custom(VetCareFont.regular, size: 17, relativeTo: .body))
            .tint(.vetcarePrimary)
            .background(Color.vetcareBackground)
    }
}

extension View {
    /// Apply once at each app root: LINE Seed Sans TH everywhere,
    /// token-green tint (borderedProminent buttons go web-green),
    /// token background behind the content.
    public func vetCareChrome() -> some View {
        modifier(VetCareChromeModifier())
    }

    /// Web-style list-row card (surface, hairline, radius, padding).
    func vetCardRow() -> some View {
        self
            .padding(12)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Color.vetcareSurface, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
            .overlay {
                RoundedRectangle(cornerRadius: 10, style: .continuous)
                    .strokeBorder(Color.vetcareOutline, lineWidth: 1)
            }
    }
}
