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
