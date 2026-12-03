//! Test de fumée lancé en CI (EXPLORE_SMOKE=<fichier>) : ouvre de vrais onglets,
//! note ce que l'app reçoit dans le fichier, puis quitte. Inactif sans la variable.

use std::io::Write;
use std::time::Duration;
use tauri::{AppHandle, Listener, Manager};

pub fn spawn(app: &AppHandle) {
    let Ok(path) = std::env::var("EXPLORE_SMOKE") else { return };
    let log = move |line: String| {
        if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(&path) {
            let _ = writeln!(f, "{line}");
        }
    };
    for event in ["tab:loading", "tab:loaded", "tab:title", "smoke:ui"] {
        let log = log.clone();
        app.listen_any(event, move |e| log(format!("{event} {}", e.payload())));
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_secs(5)).await;
        for (id, url, private) in [("smoke1", "https://example.com/", false), ("smoke2", "https://example.org/", true)] {
            let r = crate::tabs::tab_open(app.clone(), app.state(), id.into(), url.into(), private).await;
            log(format!("tab_open {id} private={private} -> {r:?}"));
        }
        tokio::time::sleep(Duration::from_secs(20)).await;
        log("fin".into());
        app.exit(0);
    });
}
