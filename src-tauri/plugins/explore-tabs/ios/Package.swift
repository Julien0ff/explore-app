// swift-tools-version:5.3
// Explore mobile, iPhone : chaque onglet est une WKWebView, sous la vue de l'interface (Tauri).

import PackageDescription

let package = Package(
  name: "tauri-plugin-explore-tabs",
  platforms: [
    .iOS(.v15),
  ],
  products: [
    .library(
      name: "tauri-plugin-explore-tabs",
      type: .static,
      targets: ["tauri-plugin-explore-tabs"])
  ],
  dependencies: [
    .package(name: "Tauri", path: "../.tauri/tauri-api")
  ],
  targets: [
    .target(
      name: "tauri-plugin-explore-tabs",
      dependencies: [
        .byName(name: "Tauri")
      ],
      path: "Sources")
  ]
)
