//! Explore mobile : chaque onglet est une vue web native du système, placée sous l'interface.
//! Tout le travail se fait côté Kotlin (`android/`) ; ce crate ne fait que l'enregistrer.

use tauri::plugin::{Builder, TauriPlugin};
use tauri::Runtime;

#[cfg(target_os = "android")]
const PLUGIN_IDENTIFIER: &str = "com.explore.tabs";

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("explore-tabs")
        .setup(|_app, _api| {
            #[cfg(target_os = "android")]
            _api.register_android_plugin(PLUGIN_IDENTIFIER, "TabsPlugin")?;
            Ok(())
        })
        .build()
}
