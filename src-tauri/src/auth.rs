//! Connexion au compte Explore (Firebase : Google et liens de connexion par e-mail).
//!
//! La connexion s'ouvre dans le navigateur du système (Google refuse les
//! webviews intégrées). Le navigateur revient sur http://127.0.0.1:36963 :
//! - `/auth/callback` : retour d'un lien de connexion Firebase ; la page renvoie
//!   son URL complète au serveur local ;
//! - `/auth/google` : page qui ouvre la fenêtre Google de Firebase puis renvoie
//!   les jetons obtenus.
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
const FIREBASE_SDK: &str = "12.19.0";
static RUNNING: AtomicBool = AtomicBool::new(false);
static STATE: Mutex<String> = Mutex::new(String::new());

const STYLE: &str = "body{font:15px/1.5 system-ui,sans-serif;display:grid;place-items:center;height:100vh;margin:0;background:#0d1426;color:#e6ebf5}p{color:#8a97b3}button{font:inherit;font-weight:600;padding:10px 18px;border:0;border-radius:8px;background:#5b95ff;color:#0d1426;cursor:pointer}";

const CALLBACK_SCRIPT: &str = r#"
fetch('/auth/complete', { method: 'POST', body: location.href })
  .then((r) => { if (!r.ok) throw 0; t.textContent = 'Connecté'; s.textContent = 'Vous pouvez fermer cet onglet et revenir dans Explore.'; })
  .catch(() => { t.textContent = 'Échec'; s.textContent = 'Explore ne répond pas. Relancez la connexion depuis l’application.'; });
"#;

const GOOGLE_SCRIPT: &str = r#"
import { initializeApp } from 'https://www.gstatic.com/firebasejs/__SDK__/firebase-app.js';
import { getAuth, GoogleAuthProvider, signInWithPopup } from 'https://www.gstatic.com/firebasejs/__SDK__/firebase-auth.js';
const q = new URLSearchParams(location.search);
const back = (params) => fetch('/auth/complete', { method: 'POST', body: '/auth/callback?' + new URLSearchParams({ state: q.get('state'), ...params }) });
const done = (ok) => { t.textContent = ok ? 'Connecté' : 'Échec'; s.textContent = ok ? 'Vous pouvez fermer cet onglet et revenir dans Explore.' : 'Relancez la connexion depuis l’application.'; };
b.onclick = async () => {
  b.hidden = true; t.textContent = 'Connexion en cours…';
  try {
    const auth = getAuth(initializeApp({ apiKey: q.get('key'), authDomain: q.get('domain') }));
    const result = await signInWithPopup(auth, new GoogleAuthProvider());
    const c = GoogleAuthProvider.credentialFromResult(result);
    const r = await back({ id_token: c?.idToken ?? '', access_token: c?.accessToken ?? '' });
    done(r.ok);
  } catch (e) {
    await back({ error: e?.code === 'auth/popup-closed-by-user' ? 'Connexion annulée' : String(e?.message ?? e) }).catch(() => {});
    done(false);
  }
};
"#;

fn page(body: &str, script: &str, module: bool) -> String {
    let kind = if module { " type=\"module\"" } else { "" };
    format!(
        "<!doctype html><html lang=\"fr\"><head><meta charset=\"utf-8\"><title>Explore</title><style>{STYLE}</style></head>\
<body><div>{body}</div><script{kind}>{script}</script></body></html>"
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
                html(page("<h2 id=\"t\">Connexion en cours…</h2><p id=\"s\">Ne fermez pas cette page.</p>", CALLBACK_SCRIPT, false))
            } else if request_line.starts_with("GET /auth/google") {
                html(page(
                    "<h2 id=\"t\">Connexion à Explore</h2><p id=\"s\">Continuez avec votre compte Google.</p><button id=\"b\">Continuer avec Google</button>",
                    &GOOGLE_SCRIPT.replace("__SDK__", FIREBASE_SDK),
                    true,
                ))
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
