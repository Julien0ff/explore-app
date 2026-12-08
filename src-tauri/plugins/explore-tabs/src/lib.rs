//! Explore mobile : chaque onglet est une vue web native du système, placée sous l'interface.
//! Tout le travail se fait côté Kotlin (`android/`) et Swift (`ios/`) ; ce crate ne fait que l'enregistrer.

use tauri::plugin::{Builder, TauriPlugin};
use tauri::Runtime;

#[cfg(target_os = "android")]
const PLUGIN_IDENTIFIER: &str = "com.explore.tabs";

#[cfg(target_os = "ios")]
tauri::ios_plugin_binding!(init_plugin_explore_tabs);

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("explore-tabs")
        .setup(|_app, _api| {
            #[cfg(target_os = "android")]
            _api.register_android_plugin(PLUGIN_IDENTIFIER, "TabsPlugin")?;
            #[cfg(target_os = "ios")]
            _api.register_ios_plugin(init_plugin_explore_tabs)?;
            Ok(())
        })
        .build()
}
