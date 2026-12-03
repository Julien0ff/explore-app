//! Connexion au compte Explore (Firebase : Google et liens de connexion par e-mail).
//!
//! La connexion s'ouvre dans le navigateur du système (Google refuse les
//! webviews intégrées). Le navigateur revient sur http://127.0.0.1:36963 :
//! - `/auth/callback` : retour d'un lien de connexion Firebase ; la page renvoie
//!   son URL complète au serveur local ;
//! - `/auth/google?client=…&state=…` : redirige vers Google ;
//! - `/auth/google/callback` : retour de Google, la page renvoie le jeton d'accès.
//!
//! La fenêtre Google de Firebase (signInWithPopup) n'est pas utilisée : depuis une
//! autre origine que firebaseapp.com, le navigateur cloisonne son stockage et le
//! résultat n'arrivait jamais. Il faut que l'adresse
//! http://127.0.0.1:36963/auth/google/callback figure dans les URI de redirection
//! du client OAuth Web du projet (console Google Cloud, Identifiants).
//!
//! Chaque connexion porte un `state` aléatoire : une autre page ouverte dans le
//! navigateur ne peut pas faire connecter l'app à un compte qui n'est pas le sien.
//! Le port est fixe car 127.0.0.1 doit figurer dans les domaines autorisés de Firebase.

use chacha20poly1305::aead::{rand_core::RngCore, OsRng};
use parking_lot::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{AppHandle, Emitter};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

const PORT: u16 = 36963;
static RUNNING: AtomicBool = AtomicBool::new(false);
static STATE: Mutex<String> = Mutex::new(String::new());

const STYLE: &str = "body{font:15px/1.5 system-ui,sans-serif;display:grid;place-items:center;height:100vh;margin:0;background:#0d1426;color:#e6ebf5}p{color:#8a97b3}button{font:inherit;font-weight:600;padding:10px 18px;border:0;border-radius:8px;background:#5b95ff;color:#0d1426;cursor:pointer}";

const CALLBACK_SCRIPT: &str = r#"
fetch('/auth/complete', { method: 'POST', body: location.href })
  .then((r) => { if (!r.ok) throw 0; t.textContent = 'Connecté'; s.textContent = 'Vous pouvez fermer cet onglet et revenir dans Explore.'; })
  .catch(() => { t.textContent = 'Échec'; s.textContent = 'Explore ne répond pas. Relancez la connexion depuis l’application.'; });
"#;

/// Retour de Google (`#access_token=…&state=…`) : renvoie le jeton au serveur local.
/// Le jeton est dans le fragment de l'URL, que le navigateur n'envoie jamais au serveur.
const GOOGLE_SCRIPT: &str = r#"
const h = new URLSearchParams(location.hash.slice(1));
history.replaceState(null, '', location.pathname);
const params = h.get('access_token')
  ? { state: h.get('state') ?? '', access_token: h.get('access_token') }
  : { state: h.get('state') ?? '', error: h.get('error') === 'access_denied' ? 'Connexion annulée' : (h.get('error') ?? 'Réponse de Google incomplète') };
fetch('/auth/complete', { method: 'POST', body: '/auth/callback?' + new URLSearchParams(params) })
  .then((r) => { if (!r.ok || params.error) throw 0; t.textContent = 'Connecté'; s.textContent = 'Vous pouvez fermer cet onglet et revenir dans Explore.'; })
  .catch(() => { t.textContent = 'Échec'; s.textContent = params.error ?? 'Relancez la connexion depuis l’application.'; });
"#;

/// Adresse de Google pour une connexion qui revient sur le serveur local (flux implicite, jeton d'accès).
fn google_url(client: &str, state: &str) -> String {
    let mut u = url::Url::parse("https://accounts.google.com/o/oauth2/v2/auth").expect("URL fixe");
    u.query_pairs_mut()
        .append_pair("client_id", client)
        .append_pair("redirect_uri", &format!("http://127.0.0.1:{PORT}/auth/google/callback"))
        .append_pair("response_type", "token")
        .append_pair("scope", "openid email profile")
        .append_pair("prompt", "select_account")
        .append_pair("state", state);
    u.into()
}

fn page(body: &str, script: &str) -> String {
    format!(
        "<!doctype html><html lang=\"fr\"><head><meta charset=\"utf-8\"><title>Explore</title><style>{STYLE}</style></head>\
<body><div>{body}</div><script>{script}</script></body></html>"
    )
}

fn fresh_state() -> String {
    let mut bytes = [0u8; 16];
    OsRng.fill_bytes(&mut bytes);
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// Vrai si `href` (URL ou chemin) porte le `state` de la connexion en cours.
fn has_state(href: &str, state: &str) -> bool {
    if state.is_empty() {
        return false;
    }
    let Ok(u) =
        url::Url::parse(&format!("http://127.0.0.1:{PORT}")).and_then(|base| base.join(href))
    else {
        return false;
    };
    u.host_str() == Some("127.0.0.1")
        && u.port() == Some(PORT)
        && u.path() == "/auth/callback"
        && u.query_pairs().any(|(k, v)| k == "state" && v == state)
}

/// Démarre le serveur local et renvoie l'adresse de retour, avec un nouveau `state`.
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
    // Un même state sert jusqu'à son usage : demander un lien puis cliquer sur Google ne casse pas le lien.
    let state = {
        let mut current = STATE.lock();
        if current.is_empty() {
            *current = fresh_state();
        }
        current.clone()
    };
    Ok(format!(
        "http://127.0.0.1:{PORT}/auth/callback?state={state}"
    ))
}

async fn serve(listener: TcpListener, app: AppHandle) {
    loop {
        let Ok((mut stream, _)) = listener.accept().await else {
            continue;
        };
        let app = app.clone();
        tokio::spawn(async move {
            let mut buf = Vec::new();
            let mut chunk = [0u8; 4096];
            // Lecture des en-têtes puis du corps annoncé (petit : une URL).
            let (head_end, length) = loop {
                let Ok(n) = stream.read(&mut chunk).await else {
                    return;
                };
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
                let Ok(n) = stream.read(&mut chunk).await else {
                    return;
                };
                if n == 0 {
                    break;
                }
                buf.extend_from_slice(&chunk[..n]);
            }
            let request_line = String::from_utf8_lossy(&buf[..head_end])
                .lines()
                .next()
                .unwrap_or_default()
                .to_string();

            let head = String::from_utf8_lossy(&buf[..head_end]).to_ascii_lowercase();
            let same_origin = head
                .lines()
                .filter_map(|l| l.strip_prefix("origin:"))
                .all(|o| o.trim() == format!("http://127.0.0.1:{PORT}"));

            let html = |doc: String| {
                format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nCache-Control: no-store\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                    doc.len(),
                    doc
                )
            };
            let response = if request_line.starts_with("GET /auth/callback") {
                html(page("<h2 id=\"t\">Connexion en cours…</h2><p id=\"s\">Ne fermez pas cette page.</p>", CALLBACK_SCRIPT))
            } else if request_line.starts_with("GET /auth/google/callback") {
                html(page("<h2 id=\"t\">Connexion en cours…</h2><p id=\"s\">Ne fermez pas cette page.</p>", GOOGLE_SCRIPT))
            } else if let Some(target) = request_line.strip_prefix("GET /auth/google?") {
                // Seule la connexion en cours peut partir chez Google : le state doit correspondre.
                let query = target.split(' ').next().unwrap_or_default();
                let params: std::collections::HashMap<_, _> = url::form_urlencoded::parse(query.as_bytes()).into_owned().collect();
                let current = STATE.lock().clone();
                match (params.get("client"), params.get("state")) {
                    (Some(client), Some(state)) if !current.is_empty() && *state == current && client.ends_with(".apps.googleusercontent.com") => format!(
                        "HTTP/1.1 302 Found\r\nLocation: {}\r\nCache-Control: no-store\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
                        google_url(client, state)
                    ),
                    _ => "HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".to_string(),
                }
            } else if request_line.starts_with("POST /auth/complete") && same_origin {
                let end = (head_end + length).min(buf.len());
                let href = String::from_utf8_lossy(&buf[head_end..end]).to_string();
                let state = std::mem::take(&mut *STATE.lock());
                if has_state(&href, &state) {
                    let full = url::Url::parse(&format!("http://127.0.0.1:{PORT}"))
                        .and_then(|b| b.join(&href))
                        .map(|u| u.to_string())
                        .unwrap_or_default();
                    let _ = app.emit("auth:callback", full);
                    "HTTP/1.1 204 No Content\r\nConnection: close\r\n\r\n".to_string()
                } else {
                    *STATE.lock() = state;
                    "HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
                        .to_string()
                }
            } else {
                "HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
                    .to_string()
            };
            let _ = stream.write_all(response.as_bytes()).await;
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn state_must_match() {
        assert!(has_state(
            "http://127.0.0.1:36963/auth/callback?state=abc&mode=signIn",
            "abc"
        ));
        assert!(has_state("/auth/callback?state=abc&id_token=x", "abc"));
        assert!(!has_state("/auth/callback?state=abd", "abc"));
        assert!(!has_state("/auth/callback?state=", ""));
        assert!(!has_state(
            "http://evil.example/auth/callback?state=abc",
            "abc"
        ));
        assert!(!has_state("/other?state=abc", "abc"));
    }

    #[test]
    fn states_are_random() {
        let a = fresh_state();
        assert_eq!(a.len(), 32);
        assert_ne!(a, fresh_state());
    }
}
