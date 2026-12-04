//! Test de fumée lancé en CI (EXPLORE_SMOKE=<fichier>) : ouvre de vrais onglets,
//! note ce que l'app reçoit dans le fichier, puis quitte. Inactif sans la variable.
//!
//! Phase 1 : onglets ouverts directement puis par l'interface (lien explore), recherche,
//! connexion locale. Phase 2 (EXPLORE_SMOKE_PHASE=2) : relance avec l'onglet restauré.

use std::io::Write;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Listener, Manager};

/// Relit l'état de l'interface (onglets, adresse, notification) et le renvoie en événement.
const READ_UI: &str = r#"
window.__TAURI_INTERNALS__.invoke('plugin:event|emit', { event: 'smoke:ui', payload: JSON.stringify({
  tabs: [...document.querySelectorAll('[role=tab]')].map((e) => e.textContent.trim()),
  address: document.querySelector('input')?.value ?? null,
  toast: document.querySelector('.toast-in')?.textContent ?? null,
}) });
"#;

const NET_UI: &str = r#"
Promise.all([
  fetch('https://firestore.googleapis.com/', { mode: 'no-cors' }).then(() => 'firestore joignable', (e) => 'firestore bloqué : ' + e),
  new Promise((res) => {
    const i = new Image();
    i.onload = () => res('vignette ' + i.naturalWidth + 'x' + i.naturalHeight);
    i.onerror = () => res('vignette en erreur');
    i.src = '__THUMB__';
  }),
]).then((r) => window.__TAURI_INTERNALS__.invoke('plugin:event|emit', { event: 'smoke:net', payload: r.join(' ; ') }));
"#;

pub fn spawn(app: &AppHandle) {
    let Ok(path) = std::env::var("EXPLORE_SMOKE") else { return };
    let phase2 = std::env::var("EXPLORE_SMOKE_PHASE").is_ok_and(|p| p == "2");
    let start = std::time::Instant::now();
    let log = move |line: String| {
        if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(&path) {
            // Temps écoulé depuis le lancement : mesure la durée de chargement des pages.
            let _ = writeln!(f, "[{:>6} ms] {line}", start.elapsed().as_millis());
        }
    };
    for event in ["tab:loading", "tab:loaded", "tab:title", "smoke:ui", "smoke:net", "vpn:down"] {
        let log = log.clone();
        app.listen_any(event, move |e| log(format!("{event} {}", e.payload())));
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let ui = |script: &str| {
            if let Some(w) = app.get_webview("ui") {
                let _ = w.eval(script);
            }
        };
        tokio::time::sleep(Duration::from_secs(8)).await;
        if phase2 {
            log("phase 2 : onglet restauré".into());
            tokio::time::sleep(Duration::from_secs(10)).await;
            ui(READ_UI);
            tokio::time::sleep(Duration::from_secs(2)).await;
            log("fin".into());
            app.exit(0);
            return;
        }
        for (id, url, private) in [("smoke1", "https://example.com/", false), ("smoke2", "https://example.org/", true)] {
            let r = crate::tabs::tab_open(app.clone(), app.state(), id.into(), url.into(), private).await;
            log(format!("tab_open {id} private={private} -> {r:?}"));
        }
        // Chemin réel : l'interface ouvre l'onglet elle-même.
        let _ = app.emit("deep-link", "https://example.net/");
        // Retour de connexion d'un autre site (state inconnu) : l'interface doit le refuser.
        let _ = app.emit("deep-link", "explore://auth?state=autre&access_token=faux");
        tokio::time::sleep(Duration::from_millis(1500)).await;
        ui(READ_UI);
        let mut thumbnail = String::new();
        for kind in ["images", "videos", "news"] {
            let k = serde_json::from_value(serde_json::json!(kind)).expect("type");
            let results = crate::search::search_vertical("chat".into(), k, None).await;
            if kind == "images" {
                thumbnail = results.first().and_then(|r| r["thumbnail"].as_str()).unwrap_or_default().to_string();
            }
            log(format!("search {kind}: {} résultats", results.len()));
        }
        // Réseau de l'interface : Firebase (CSP) et une vignette d'image (via le proxy local).
        ui(&NET_UI.replace("__THUMB__", &thumbnail.replace('\'', "%27")));
        // Serveur VPN mort : il doit être refusé, pas activé.
        let r = crate::shield::vpn_check("127.0.0.1:1").await;
        log(format!("vpn serveur mort -> {r:?}"));
        for country in ["fr", "us"] {
            let start = std::time::Instant::now();
            let r = crate::vpn::pick(country).await;
            log(format!("vpn {country} -> {} ({} ms)", if r.is_ok() { "serveur trouvé" } else { "aucun" }, start.elapsed().as_millis()));
        }
        tokio::time::sleep(Duration::from_secs(10)).await;
        ui(READ_UI);
        log(captures(&app).await);
        // Prépare la phase 2 : un seul onglet web à restaurer au prochain lancement.
        ui(r#"localStorage.setItem('explore:tabs', JSON.stringify({ urls: ['https://example.net/'], titles: [''], active: 0 }));"#);
        tokio::time::sleep(Duration::from_secs(3)).await;
        log("fin".into());
        app.exit(0);
    });
}

/// Capture l'onglet ouvert par l'interface (visible à l'écran), puis copie et enregistre l'image.
async fn captures(app: &AppHandle) -> String {
    let Some(webview) = app.webviews().into_iter().find(|(l, _)| l.starts_with("tab-") && !l.contains("smoke")).map(|(_, w)| w) else {
        return "capture: aucun onglet de l'interface".into();
    };
    let mut out = Vec::new();
    // La même capture sur la webview de l'interface : si elle bloque aussi, c'est l'affichage de la machine.
    #[cfg(windows)]
    if let Some(ui) = app.get_webview("ui") {
        let r = crate::capture::cdp(&ui, "Page.captureScreenshot", serde_json::json!({ "format": "png" }), 8).await;
        out.push(format!("sonde interface: {}", r.map(|v| format!("{} car. base64", v["data"].as_str().map_or(0, str::len))).unwrap_or_else(|e| e)));
    }
    // Comme dans l'application : on capture l'onglet affiché (WebView2 ne dessine pas un onglet masqué).
    let _ = webview.set_bounds(tauri::Rect {
        position: tauri::LogicalPosition::new(0.0, 80.0).into(),
        size: tauri::LogicalSize::new(1000.0, 600.0).into(),
    });
    let _ = webview.show();
    tokio::time::sleep(std::time::Duration::from_millis(1500)).await;
    for full in [false, true] {
        match crate::capture::capture(&webview, full).await {
            Ok(png) => {
                let size = (u32::from_be_bytes(png[16..20].try_into().unwrap_or_default()), u32::from_be_bytes(png[20..24].try_into().unwrap_or_default()));
                out.push(format!("capture full={full}: {} octets, {}x{}", png.len(), size.0, size.1));
                if !full {
                    out.push(format!("copie: {:?}", crate::capture::copy(app, &png)));
                    out.push(format!("enregistrement: {:?}", crate::capture::save(app, &png)));
                }
            }
            Err(e) => out.push(format!("capture full={full}: erreur {e}")),
        }
    }
    out.join("\n")
}
