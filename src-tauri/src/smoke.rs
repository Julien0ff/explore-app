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
    for event in ["tab:loading", "tab:loaded", "tab:title", "smoke:ui", "smoke:net", "vpn:down", "download", "download:progress", "tab:open", "tab:window", "tab:request"] {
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
        if std::env::var("EXPLORE_SMOKE_PHASE").is_ok_and(|p| p == "3") {
            placement(&app, &log).await;
            downloads(&app, &log).await;
            log("fin".into());
            app.exit(0);
            return;
        }
        if phase2 {
            log("phase 2 : onglet restauré".into());
            tokio::time::sleep(Duration::from_secs(10)).await;
            ui(READ_UI);
            // Phase 3 : sans l'accueil du premier lancement, qui masque les pages.
            ui(&skip_welcome());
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

const SKIP_WELCOME: &str = r#"
(() => {
  const s = JSON.parse(localStorage.getItem('explore:settings') || '{"state":{},"version":0}');
  s.state = { ...s.state, onboarded: true, seenVersion: '__VERSION__' };
  localStorage.setItem('explore:settings', JSON.stringify(s));
})();
"#;

fn skip_welcome() -> String {
    SKIP_WELCOME.replace("__VERSION__", env!("CARGO_PKG_VERSION"))
}

/// Emplacement que l'interface réserve à la page, en pixels physiques.
const PANE: &str = "(() => { const r = document.querySelector('[data-web-pane]')?.getBoundingClientRect(); \
 return r ? [r.left, r.top, r.width, r.height].map((v) => Math.round(v * devicePixelRatio)).join(',') + ' (x' + devicePixelRatio + ')' : 'aucun'; })()";

/// Phase 3 : des pages .html du disque, très rapides à charger, doivent remplir leur emplacement.
async fn placement(app: &AppHandle, log: &impl Fn(String)) {
    let Some(ui) = app.get_webview("ui") else { return };
    let Some(window) = app.get_window("main") else { return };
    let dir = std::env::temp_dir().join("explore smoke");
    let _ = std::fs::create_dir_all(&dir);
    // Page passée au lancement (double-clic) : mesurée avant tout rechargement de l'interface.
    for (label, tab) in app.webviews().into_iter().filter(|(l, _)| l.starts_with("tab-")) {
        log(format!("placement lancement {label} {:?}: {}", tab.url().map(|u| u.to_string()), measure(&ui, &window, &tab).await));
    }
    // L'accueil masque les pages : on le passe, puis on recharge l'interface.
    let screen = "document.body.innerText.replace(/\\s+/g, ' ').slice(0, 160)";
    log(format!("écran: {:?}", crate::script::eval_string(&ui, screen).await));
    let _ = ui.eval(skip_welcome());
    let _ = ui.eval("setTimeout(() => location.reload(), 200)");
    tokio::time::sleep(Duration::from_secs(5)).await;
    log(format!("écran: {:?}", crate::script::eval_string(&ui, screen).await));
    for i in 0..8 {
        let file = dir.join(format!("page {i}.html"));
        let _ = std::fs::write(&file, format!("<!doctype html><title>locale {i}</title><p>page {i}</p>"));
        let before: Vec<String> = app.webviews().into_keys().collect();
        match i {
            3 => drop(window.maximize()),
            4 => drop(window.unmaximize()),
            5 => {
                let _ = window.minimize();
                tokio::time::sleep(Duration::from_secs(2)).await;
            }
            _ => {}
        }
        if i < 6 {
            // Double-clic quand Explore est déjà ouvert : une seconde instance transmet le fichier.
            let Ok(exe) = std::env::current_exe() else { return };
            let _ = std::process::Command::new(exe).arg(&file).env_remove("EXPLORE_SMOKE").spawn();
        } else if let Ok(url) = tauri::Url::from_file_path(&file) {
            let _ = app.emit("deep-link", url.to_string());
        }
        tokio::time::sleep(Duration::from_secs(5)).await;
        match app.webviews().into_iter().find(|(l, _)| l.starts_with("tab-") && !before.contains(l)) {
            Some((_, tab)) => {
                log(format!("placement {i}: {}", measure(&ui, &window, &tab).await));
                if i == 7 {
                    new_tab_links(&tab, log).await;
                }
            }
            None => log(format!("placement {i}: aucune webview créée")),
        }
    }
}

/// Demandes de nouvel onglet : lien target=_blank (vrai clic de souris) et `window.open`, depuis une
/// page locale puis une page en ligne. Toutes doivent arriver à l'application (évènement tab:request),
/// et s'ouvrir dans un onglet (tab:open) plutôt que dans une fenêtre à part.
#[cfg(windows)]
async fn new_tab_links(tab: &tauri::Webview, log: &impl Fn(String)) {
    let local = tab.url().map(|u| u.to_string()).unwrap_or_default();
    for page in [local.as_str(), "https://example.org/"] {
        let Ok(url) = page.parse() else { continue };
        let _ = tab.navigate(url);
        tokio::time::sleep(Duration::from_secs(2)).await;
        for url in ["https://example.com/lien", "https://github.com/login"] {
            log(format!("clic sur {url} depuis {page}"));
            let _ = tab.eval(format!(
                "document.body.innerHTML = '<a target=_blank style=\"position:fixed;inset:0;background:#ccc\" href=\"{url}\">lien</a>'; \
                 window.cible = ''; document.onclick = (e) => (window.cible = e.target.outerHTML)"
            ));
            tokio::time::sleep(Duration::from_millis(800)).await;
            for kind in ["mousePressed", "mouseReleased"] {
                let at = serde_json::json!({ "type": kind, "x": 100, "y": 100, "button": "left", "clickCount": 1 });
                if let Err(e) = crate::capture::cdp(tab, "Input.dispatchMouseEvent", at, 5).await {
                    log(format!("clic impossible : {e}"));
                }
            }
            tokio::time::sleep(Duration::from_secs(3)).await;
            log(format!("élément cliqué : {:?}", crate::script::eval_string(tab, "window.cible").await));
        }
        let open = serde_json::json!({ "expression": "String(window.open('https://example.com/script'))", "userGesture": true });
        log(format!("window.open depuis {page} : {:?}", crate::capture::cdp(tab, "Runtime.evaluate", open, 8).await));
        tokio::time::sleep(Duration::from_secs(3)).await;
        // Fenêtres ouvertes à l'écran : il ne doit y avoir que celle d'Explore.
        let windows = std::process::Command::new("powershell")
            .args(["-NoProfile", "-Command", "Get-Process | Where-Object MainWindowTitle | ForEach-Object { $_.ProcessName + ' : ' + $_.MainWindowTitle }"])
            .output()
            .map(|o| String::from_utf8_lossy(&o.stdout).replace(['\r', '\n'], " | "));
        log(format!("fenêtres : {windows:?}"));
    }
}

#[cfg(not(windows))]
async fn new_tab_links(_tab: &tauri::Webview, _log: &impl Fn(String)) {}

async fn measure(ui: &tauri::Webview, window: &tauri::Window, tab: &tauri::Webview) -> String {
    let pane = crate::script::eval_string(ui, PANE).await;
    let scale = window.scale_factor();
    let (at, size) = (tab.position(), tab.size());
    let seen = crate::script::eval_string(tab, "innerWidth + 'x' + innerHeight + ' ' + document.visibilityState").await;
    format!("emplacement {pane:?} ; webview {at:?} {size:?} ; page {seen:?} ; écran {scale:?}")
}

const FAST_BYTES: usize = 300 * 1024 * 1024;

/// Petit serveur de fichiers : /fast (300 Mo d'un coup) et /slow (1 Mo/s pendant 20 s).
async fn serve_files(listener: tokio::net::TcpListener) {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    while let Ok((mut stream, _)) = listener.accept().await {
        tauri::async_runtime::spawn(async move {
            let mut head = [0u8; 4096];
            let n = stream.read(&mut head).await.unwrap_or(0);
            let slow = String::from_utf8_lossy(&head[..n]).contains("/slow");
            let total = if slow { 20 * 1024 * 1024 } else { FAST_BYTES };
            let name = if slow { "slow" } else { "fast" };
            let _ = stream
                .write_all(format!("HTTP/1.1 200 OK\r\nContent-Type: application/octet-stream\r\nContent-Disposition: attachment; filename={name}.bin\r\nContent-Length: {total}\r\nConnection: close\r\n\r\n").as_bytes())
                .await;
            let chunk = vec![7u8; 1024 * 1024];
            for _ in 0..total / chunk.len() {
                if stream.write_all(&chunk).await.is_err() {
                    return;
                }
                if slow {
                    tokio::time::sleep(Duration::from_secs(1)).await;
                }
            }
            let _ = stream.shutdown().await;
        });
    }
}

/// Phase 3 : débit en direct (127.0.0.1, hors proxy) et par le proxy local, puis un téléchargement
/// dont l'onglet est fermé en route.
async fn downloads(app: &AppHandle, log: &impl Fn(String)) {
    let Ok(listener) = tokio::net::TcpListener::bind("0.0.0.0:0").await else { return };
    let Ok(port) = listener.local_addr().map(|a| a.port()) else { return };
    tauri::async_runtime::spawn(serve_files(listener));
    let lan = std::net::UdpSocket::bind("0.0.0.0:0")
        .and_then(|s| s.connect("1.1.1.1:80").and_then(|_| s.local_addr()))
        .map(|a| a.ip().to_string())
        .unwrap_or_else(|_| "127.0.0.1".into());
    let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel::<String>();
    app.listen_any("download", move |e| {
        if !e.payload().contains("\"progressing\"") {
            let _ = tx.send(e.payload().to_string());
        }
    });
    for (id, host, path, close, wait) in [
        ("direct", "127.0.0.1", "fast", false, 60),
        ("proxy", lan.as_str(), "fast", false, 60),
        ("ferme", lan.as_str(), "slow", true, 40),
    ] {
        let start = std::time::Instant::now();
        let url = format!("http://{host}:{port}/{path}?{id}");
        let r = crate::tabs::tab_open(app.clone(), app.state(), id.into(), url, false).await;
        if close {
            tokio::time::sleep(Duration::from_secs(5)).await;
            crate::tabs::tab_close(app.state(), id.into());
        }
        let end = tokio::time::timeout(Duration::from_secs(wait), rx.recv()).await;
        log(format!("download {id}: ouvert {r:?} ; fin {end:?} en {} ms", start.elapsed().as_millis()));
    }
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
