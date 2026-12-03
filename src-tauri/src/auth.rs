//! Connexion Supabase (OAuth Discord/Google, liens magiques).
//!
//! La connexion s'ouvre dans le navigateur du système (Google refuse les
//! webviews intégrées). Supabase redirige vers http://127.0.0.1:36963/auth/callback ;
//! la page renvoie son URL complète (fragment `#access_token` compris) au
//! serveur local, qui la transmet à l'interface via l'évènement `auth:callback`.
//! Le port est fixe car il doit figurer dans les Redirect URLs de Supabase.

use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{AppHandle, Emitter};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

const PORT: u16 = 36963;
static RUNNING: AtomicBool = AtomicBool::new(false);

const CALLBACK_PAGE: &str = r#"<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Explore</title>
<style>body{font:15px/1.5 system-ui,sans-serif;display:grid;place-items:center;height:100vh;margin:0;background:#111;color:#ddd}p{color:#888}</style>
</head><body><div><h2 id="t">Connexion en cours…</h2><p id="s">Ne fermez pas cette page.</p></div>
<script>
fetch('/auth/complete', { method: 'POST', body: location.href })
  .then(() => { t.textContent = 'Connecté'; s.textContent = 'Vous pouvez fermer cet onglet et revenir dans Explore.'; })
  .catch(() => { t.textContent = 'Échec'; s.textContent = 'Explore ne répond pas. Relancez la connexion depuis l’application.'; });
</script></body></html>"#;

#[tauri::command]
pub async fn auth_prepare(app: AppHandle) -> Result<String, String> {
    if !RUNNING.swap(true, Ordering::SeqCst) {
        let listener = match TcpListener::bind(("127.0.0.1", PORT)).await {
            Ok(l) => l,
            Err(e) => {
                RUNNING.store(false, Ordering::SeqCst);
                return Err(format!("Port {PORT} indisponible : {e}"));
            }
        };
        tauri::async_runtime::spawn(serve(listener, app));
    }
    Ok(format!("http://127.0.0.1:{PORT}/auth/callback"))
}

async fn serve(listener: TcpListener, app: AppHandle) {
    loop {
        let Ok((mut stream, _)) = listener.accept().await else { continue };
        let app = app.clone();
        tokio::spawn(async move {
            let mut buf = Vec::new();
            let mut chunk = [0u8; 4096];
            // Lecture des en-têtes puis du corps annoncé (petit : une URL).
            let (head_end, length) = loop {
                let Ok(n) = stream.read(&mut chunk).await else { return };
                if n == 0 || buf.len() > 64 * 1024 {
                    return;
                }
                buf.extend_from_slice(&chunk[..n]);
                if let Some(pos) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
                    let head = String::from_utf8_lossy(&buf[..pos]).to_ascii_lowercase();
                    let length = head
                        .lines()
                        .find_map(|l| l.strip_prefix("content-length:"))
                        .and_then(|v| v.trim().parse::<usize>().ok())
                        .unwrap_or(0)
                        .min(16 * 1024);
                    break (pos + 4, length);
                }
            };
            while buf.len() < head_end + length {
                let Ok(n) = stream.read(&mut chunk).await else { return };
                if n == 0 {
                    break;
                }
                buf.extend_from_slice(&chunk[..n]);
            }
            let request_line = String::from_utf8_lossy(&buf[..head_end]).lines().next().unwrap_or_default().to_string();

            let response = if request_line.starts_with("GET /auth/callback") {
                format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                    CALLBACK_PAGE.len(),
                    CALLBACK_PAGE
                )
            } else if request_line.starts_with("POST /auth/complete") {
                let end = (head_end + length).min(buf.len());
                let href = String::from_utf8_lossy(&buf[head_end..end]).to_string();
                if href.starts_with(&format!("http://127.0.0.1:{PORT}/auth/callback")) {
                    let _ = app.emit("auth:callback", href);
                }
                "HTTP/1.1 204 No Content\r\nConnection: close\r\n\r\n".to_string()
            } else {
                "HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".to_string()
            };
            let _ = stream.write_all(response.as_bytes()).await;
        });
    }
}
