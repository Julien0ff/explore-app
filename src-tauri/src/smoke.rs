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
    for event in ["tab:loading", "tab:loaded", "tab:title", "auth:callback"] {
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
        log(format!("auth: {}", auth_flow(&app).await.unwrap_or_else(|e| e)));
        tokio::time::sleep(Duration::from_secs(20)).await;
        log("fin".into());
        app.exit(0);
    });
}

/// Parcourt la connexion Google côté serveur local, avec un faux jeton.
async fn auth_flow(app: &AppHandle) -> Result<String, String> {
    let back = crate::auth::auth_prepare(app.clone()).await?;
    let state = back.split("state=").nth(1).ok_or("pas de state")?.to_string();
    let http = reqwest::Client::builder().redirect(reqwest::redirect::Policy::none()).no_proxy().build().map_err(|e| e.to_string())?;
    let go = http
        .get(format!("http://127.0.0.1:36963/auth/google?client=test.apps.googleusercontent.com&state={state}"))
        .send().await.map_err(|e| e.to_string())?;
    let location = go.headers().get("location").and_then(|v| v.to_str().ok()).unwrap_or("").to_string();
    let page = http.get("http://127.0.0.1:36963/auth/google/callback").send().await.map_err(|e| e.to_string())?.status();
    let done = http
        .post("http://127.0.0.1:36963/auth/complete")
        .header("Origin", "http://127.0.0.1:36963")
        .body(format!("/auth/callback?state={state}&access_token=faux"))
        .send().await.map_err(|e| e.to_string())?.status();
    Ok(format!("google {} -> {}, callback page {page}, complete {done}", go.status(), &location[..location.len().min(60)]))
}
