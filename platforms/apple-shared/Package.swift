// swift-tools-version: 5.9
import PackageDescription

// VetCareAppleKit (Milestone 4): the single shared Swift implementation
// for iOS and macOS — core wrapper, store, generated UniFFI bindings,
// tokens, locales, and all six feature views. The app targets keep only
// their entrypoints/shell chrome. The binary VetCareFFI.xcframework is
// built by platforms/ios/scripts/build-xcframework.sh (UniFFI header +
// modulemap generated from the Rust core).
let package = Package(
    name: "VetCareAppleKit",
    // No platforms declaration: the apps' deployment targets (iOS 18 /
    // macOS 15 in project.yml) govern; newer Swift toolchains dropped
    // the .v18/.v15 SupportedOS cases.
    products: [
        .library(name: "VetCareAppleKit", targets: ["VetCareAppleKit"])
    ],
    targets: [
        .binaryTarget(name: "VetCareFFI", path: "Frameworks/VetCareFFI.xcframework"),
        .target(
            name: "VetCareAppleKit",
            dependencies: ["VetCareFFI"],
            path: "Sources/VetCareAppleKit"
        ),
    ]
)
