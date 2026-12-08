/// Commandes du plugin Kotlin (Android), appelées depuis l'interface par `invoke('plugin:explore-tabs|…')`.
const COMMANDS: &[&str] = &[
    "open",
    "navigate",
    "show",
    "close",
    "action",
    "url",
    "capture",
    "set_ui",
    "chrome",
    "insets",
    "minimize",
    "back",
    "glass",
    "ready",
    "register_listener",
    "remove_listener",
];

fn main() {
    tauri_plugin::Builder::new(COMMANDS).android_path("android").build();
}
