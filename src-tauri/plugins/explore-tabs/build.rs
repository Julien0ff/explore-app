/// Commandes du plugin Kotlin (Android) et Swift (iPhone), appelées depuis l'interface par `invoke('plugin:explore-tabs|…')`.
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
    "blocklist",
    "take_links",
    "open_outside",
    "default_browser_status",
    "default_browser_set",
    "open_download",
    "share",
    "install_update",
    "shield_exceptions",
    "page_blocked",
    "find",
    "find_next",
    "find_clear",
    "pip",
    "download",
    "register_listener",
    "remove_listener",
];

fn main() {
    tauri_plugin::Builder::new(COMMANDS).android_path("android").ios_path("ios").build();
}
