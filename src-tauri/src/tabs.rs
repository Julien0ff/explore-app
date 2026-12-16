//! Onglets : chaque onglet est une webview native enfant de la fenêtre principale.
//!
//! L'interface (webview `ui`) calcule la zone de contenu et appelle `tabs_layout`
//! avec la liste des onglets visibles et leur rectangle ; les autres sont masqués.
//! Les pages internes (`explore://…`) sont rendues par l'interface, pas ici.

use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use tauri::webview::{DownloadEvent, NewWindowResponse, PageLoadEvent};
use tauri::{
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, PhysicalPosition, PhysicalSize, Rect, State, Url, Webview,
    WebviewBuilder, WebviewUrl,
};

struct Tab {
    webview: Webview,
    visible: bool,
}

/// Téléchargements en cours, par onglet.
#[derive(Default)]
struct Downloads(HashMap<String, usize>);

impl Downloads {
    fn start(&mut self, id: &str) {
        *self.0.entry(id.to_string()).or_default() += 1;
    }

    /// Un téléchargement de l'onglet est terminé. Vrai s'il n'en reste aucun.
    fn finish(&mut self, id: &str) -> bool {
        match self.0.get_mut(id) {
            Some(n) if *n > 1 => {
                *n -= 1;
                false
            }
            _ => {
                self.0.remove(id);
                true
            }
        }
    }

    fn busy(&self, id: &str) -> bool {
        self.0.contains_key(id)
    }
}

/// Dernière disposition demandée par l'interface.
#[derive(Default)]
struct Layout {
    visible: Vec<TabRect>,
    scale: f64,
}

// Ordre de verrouillage : `tabs` puis `layout` ; `downloads` puis `closing`.
pub struct Tabs {
    tabs: Mutex<HashMap<String, Tab>>,
    layout: Mutex<Layout>,
    downloads: Mutex<Downloads>,
    /// Onglets fermés ou mis en veille pendant un téléchargement : détruire la webview le couperait
    /// sans prévenir. Elle reste masquée, et se ferme quand le fichier est arrivé.
    closing: Mutex<HashMap<String, Webview>>,
    pub(crate) proxy: Url,
}

impl Tabs {
    pub fn new(proxy: Url) -> Self {
        Self { tabs: Default::default(), layout: Default::default(), downloads: Default::default(), closing: Default::default(), proxy }
    }

    /// Enregistre la webview d'un onglet, tout de suite à sa place. L'interface a pu demander cette
    /// place pendant la création (longue sous Windows) ; sans cela, l'onglet restait en 1×1 dans le coin.
    fn insert(&self, id: String, webview: Webview) {
        let mut tabs = self.tabs.lock();
        let layout = self.layout.lock();
        let rect = layout.visible.iter().find(|r| r.id == id);
        if let Some(rect) = rect {
            place(&webview, rect, layout.scale);
            let _ = webview.show();
        }
        tabs.insert(id, Tab { webview, visible: rect.is_some() });
    }

    /// Fin d'un téléchargement : ferme la webview qui n'attendait plus que lui.
    fn download_finished(&self, id: &str) {
        let mut downloads = self.downloads.lock();
        if !downloads.finish(id) {
            return;
        }
        if let Some(webview) = self.closing.lock().remove(id) {
            // Pas depuis l'évènement de cette même webview : elle serait détruite pendant son appel.
            tauri::async_runtime::spawn(async move {
                tokio::time::sleep(std::time::Duration::from_millis(200)).await;
                let _ = webview.close();
            });
        }
    }

    pub fn webview(&self, id: &str) -> Option<Webview> {
        self.tabs.lock().get(id).map(|t| t.webview.clone())
    }
}

#[derive(Clone, Serialize)]
struct TabPayload {
    id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    title: Option<String>,
}

#[derive(Clone, Serialize)]
struct OpenRequest {
    url: String,
    opener: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct DownloadPayload {
    url: String,
    path: Option<String>,
    filename: String,
    state: &'static str,
    /// Taille du fichier terminé, en octets.
    size: Option<u64>,
}

/// Raccourcis clavier relayés depuis les pages web vers l'interface.
/// Sans IPC : la page appelle `window.open("explore://shortcut/…")`, que
/// `on_new_window` intercepte et refuse.
const SHORTCUT_BRIDGE: &str = r#"
(() => {
  const keys = new Set(['t','w','l','k','n','d','h','j','r','1','2','3','4','5','6','7','8','9','tab']);
  const shiftKeys = new Set(['t','p','r','e','tab','b','s','x']);
  addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const key = e.key.toLowerCase();
    if (e.shiftKey ? !shiftKeys.has(key) : !keys.has(key)) return;
    e.preventDefault();
    e.stopPropagation();
    const combo = [e.ctrlKey && 'ctrl', e.metaKey && 'meta', e.shiftKey && 'shift', key].filter(Boolean).join('+');
    window.open('explore://shortcut/' + combo);
  }, true);
})();
"#;

/// Mots de passe : propose l'enregistrement après une connexion, et demande le
/// remplissage quand l'utilisateur clique ou tape dans un champ de connexion.
/// Même canal que les raccourcis (`window.open("explore://password/…")`) ; l'application
/// relit elle-même l'adresse de l'onglet, la page ne choisit pas le site.
const PASSWORD_BRIDGE: &str = r#"
(() => {
  if (window.top !== window) return;
  const send = (kind, data) => window.open('explore://password/' + kind + '?' + new URLSearchParams(data));
  const fields = (root) => {
    const password = root.querySelector('input[type=password]');
    if (!password) return null;
    const inputs = [...(password.form || document).querySelectorAll('input')];
    const before = inputs.slice(0, inputs.indexOf(password)).reverse();
    const user = before.find((i) => /^(email|text|tel)$/.test(i.type) && i.offsetParent !== null);
    return { password, user };
  };
  let asked = false;
  const ask = (e) => {
    if (asked || !e.isTrusted) return;
    const t = e.target;
    if (!(t instanceof HTMLInputElement) || !(t.type === 'password' || t.autocomplete === 'username' || /^(email|text)$/.test(t.type))) return;
    const f = fields(t.form || document);
    if (!f || (t !== f.password && t !== f.user)) return;
    asked = true;
    send('fill', {});
  };
  addEventListener('pointerdown', ask, true);
  addEventListener('keydown', ask, true);
  let last = '';
  const offer = (root) => {
    const f = fields(root);
    if (!f || !f.password.value) return;
    const data = { username: f.user ? f.user.value : '', password: f.password.value };
    const key = data.username + '\n' + data.password;
    if (key === last) return;
    last = key;
    // Gardée aussi pour l'application : si WebKit bloque `window.open` (connexion lancée
    // par un script, sans clic), elle la relit au départ de la page suivante.
    pending = JSON.stringify(data);
    send('offer', data);
  };
  let pending = '';
  Object.defineProperty(window, '__exploreTakeOffer', {
    value: () => { const p = pending; pending = ''; return p; },
    configurable: false,
    writable: false,
  });
  addEventListener('submit', (e) => offer(e.target), true);
  addEventListener('click', (e) => {
    const b = e.target instanceof Element && e.target.closest('button, input[type=submit]');
    if (b && e.isTrusted) setTimeout(() => offer(b.closest('form') || document), 0);
  }, true);
  addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.isTrusted && e.target instanceof HTMLInputElement) offer(e.target.form || document);
  }, true);
  window.__exploreFill = (username, password) => {
    const f = fields(document);
    if (!f) return;
    const set = (input, value) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    };
    if (f.user && username && !f.user.value) set(f.user, username);
    set(f.password, password);
    last = username + '\n' + password;
  };
})();
"#;

/// Éclairage ambiant : la couleur dominante de la page (theme-color, halo des vidéos
/// YouTube, sinon fond de la page), que l'application lit à intervalles réguliers.
const AMBIENT_BRIDGE: &str = r#"
(() => {
  if (window.top !== window) return;
  const hex = (css) => {
    const m = /^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?/.exec(css || '');
    if (m) return m[4] !== undefined && +m[4] < 0.5 ? null : '#' + [m[1], m[2], m[3]].map((n) => (+n).toString(16).padStart(2, '0')).join('');
    const h = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec((css || '').trim());
    if (!h) return null;
    const v = h[1].length === 3 ? [...h[1]].map((c) => c + c).join('') : h[1];
    return '#' + v.toLowerCase();
  };
  const probe = document.createElement('i');
  const resolve = (css) => {
    if (!css) return null;
    const direct = hex(css);
    if (direct) return direct;
    probe.style.color = css;
    document.documentElement.appendChild(probe);
    const out = hex(getComputedStyle(probe).color);
    probe.remove();
    return out;
  };
  // Image de la vidéo qui joue, réduite à 16×9 et moyennée (en évitant les bandes noires).
  const canvas = document.createElement('canvas');
  canvas.width = 16;
  canvas.height = 9;
  const video = () => {
    const v = [...document.querySelectorAll('video')].find((m) => !m.paused && m.readyState > 1 && m.videoWidth > 0 && m.getBoundingClientRect().width > 200);
    if (!v) return null;
    try {
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(v, 0, 0, 16, 9);
      const d = ctx.getImageData(0, 0, 16, 9).data;
      let r = 0, g = 0, b = 0, n = 0;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i] + d[i + 1] + d[i + 2] < 30) continue;
        r += d[i]; g += d[i + 1]; b += d[i + 2]; n++;
      }
      return n > 8 ? hex('rgb(' + Math.round(r / n) + ',' + Math.round(g / n) + ',' + Math.round(b / n) + ')') : null;
    } catch { return null; }
  };
  // Une couleur franche (ni gris, ni blanc, ni noir) ?
  const vivid = (c) => {
    if (!c) return false;
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    return max - min > 40 && max > 50;
  };
  const bg = (el) => el && hex(getComputedStyle(el).backgroundColor);
  // Bandeau du site (en-tête, barre de navigation) : souvent sa couleur, quand le fond est blanc.
  const banner = () => {
    for (const el of document.querySelectorAll('header, nav, [role=banner], #header, .header, #masthead')) {
      const r = el.getBoundingClientRect();
      if (r.top > 200 || r.width < innerWidth / 2) continue;
      const c = bg(el);
      if (vivid(c)) return c;
    }
    return null;
  };
  const pick = () => {
    const metas = [...document.querySelectorAll('meta[name=theme-color]')];
    const meta = metas.find((m) => !m.media || matchMedia(m.media).matches) || metas[0];
    const theme = resolve(meta && meta.content);
    const page = bg(document.body) || bg(document.documentElement);
    return video() || (vivid(theme) && theme) || banner() || theme || page;
  };
  // Lue par l'application (`tab_ambient`) : une page ne peut pas nous écrire sans clic.
  Object.defineProperty(window, '__exploreAmbient', { value: () => pick() || '', configurable: false, writable: false });
})();
"#;

/// Couleur `#rrggbb` renvoyée par une page, ou rien si elle est mal formée.
fn ambient_color(raw: &str) -> Option<String> {
    let c = raw.trim().to_ascii_lowercase();
    (c.len() == 7 && c.starts_with('#') && c[1..].bytes().all(|b| b.is_ascii_hexdigit())).then_some(c)
}

/// Une vidéo ou un son joue-t-il dans l'onglet ? (Un onglet qui joue n'est pas mis en veille.)
#[tauri::command]
pub async fn tab_playing(tabs: State<'_, Tabs>, id: String) -> Result<bool, String> {
    let webview = tabs.webview(&id).ok_or("onglet inconnu")?;
    let script = "[...document.querySelectorAll('video,audio')].some((m) => !m.paused && !m.muted && m.readyState > 2) ? 'oui' : ''";
    Ok(crate::script::eval_string(&webview, script).await?.is_some())
}

/// Couleur dominante de la page affichée par l'onglet (éclairage ambiant).
#[tauri::command]
pub async fn tab_ambient(tabs: State<'_, Tabs>, id: String) -> Result<Option<String>, String> {
    let webview = tabs.webview(&id).ok_or("onglet inconnu")?;
    let raw = crate::script::eval_string(&webview, "window.__exploreAmbient ? window.__exploreAmbient() : ''").await?;
    Ok(raw.as_deref().and_then(ambient_color))
}

#[derive(Clone, Serialize)]
struct PasswordPayload {
    id: String,
    site: String,
    username: Option<String>,
    password: Option<String>,
}

/// Hôte sans `www.`, pour comparer un site enregistré à l'onglet.
fn bare_host(url: &str) -> Option<String> {
    let parsed = url::Url::parse(url).or_else(|_| url::Url::parse(&format!("https://{url}"))).ok()?;
    let host = parsed.host_str()?.to_ascii_lowercase();
    Some(host.strip_prefix("www.").unwrap_or(&host).to_string())
}

/// L'entrée enregistrée pour `site` vaut-elle pour la page `host` (même site ou sous-domaine) ?
fn site_matches(site: &str, host: &str) -> bool {
    match (bare_host(site), bare_host(host)) {
        (Some(site), Some(host)) => host == site || host.ends_with(&format!(".{site}")),
        _ => false,
    }
}

fn password_request(app: &AppHandle, id: &str, webview: &tauri::Webview, url: &url::Url) {
    let Some(kind) = url.path().strip_prefix('/') else { return };
    let Some(site) = webview.url().ok().filter(|u| u.scheme() == "https").and_then(|u| bare_host(u.as_str())) else {
        return; // jamais de mot de passe sur une page non chiffrée
    };
    let param = |name: &str| url.query_pairs().find(|(k, _)| k == name).map(|(_, v)| v.into_owned());
    match kind {
        "fill" => emit(app, "password:fill", PasswordPayload { id: id.into(), site, username: None, password: None }),
        "offer" => {
            // Reçue par le canal direct : la copie de secours ne doit pas reproposer la même chose.
            let _ = webview.eval(TAKE_OFFER);
            emit(app, "password:offer", PasswordPayload {
            id: id.into(),
            site,
            username: param("username"),
            password: param("password").filter(|p| !p.is_empty()),
        })
        }
        _ => {}
    }
}

const TAKE_OFFER: &str = "window.__exploreTakeOffer ? window.__exploreTakeOffer() : ''";

#[derive(Deserialize)]
struct PendingOffer {
    username: String,
    password: String,
}

/// Secours : au départ d'une navigation, relit l'identifiant saisi sur la page qu'on quitte
/// si `window.open` a été bloqué. Le site est la dernière page HTTPS chargée par l'onglet,
/// jamais une adresse fournie par la page.
fn recover_offer(app: AppHandle, id: String, webview: Webview, left: Option<url::Url>) {
    let Some(site) = left.filter(|u| u.scheme() == "https").and_then(|u| bare_host(u.as_str())) else { return };
    tauri::async_runtime::spawn(async move {
        let Ok(Some(json)) = crate::script::eval_string(&webview, TAKE_OFFER).await else { return };
        let Ok(offer) = serde_json::from_str::<PendingOffer>(&json) else { return };
        if offer.password.is_empty() {
            return;
        }
        emit(&app, "password:offer", PasswordPayload {
            id,
            site,
            username: Some(offer.username),
            password: Some(offer.password),
        });
    });
}

/// Remplit le formulaire de connexion de l'onglet, si l'entrée correspond bien au site affiché.
#[tauri::command]
pub fn tab_fill(tabs: State<Tabs>, id: String, site: String, username: String, password: String) -> Result<(), String> {
    let webview = tabs.webview(&id).ok_or("onglet inconnu")?;
    let url = webview.url().map_err(|e| e.to_string())?;
    if url.scheme() != "https" || !url.host_str().is_some_and(|h| site_matches(&site, h)) {
        return Err("ce mot de passe n'est pas pour ce site".into());
    }
    let args = serde_json::to_string(&[username, password]).map_err(|e| e.to_string())?;
    webview
        .eval(format!("window.__exploreFill && window.__exploreFill(...{args})"))
        .map_err(|e| e.to_string())
}

/// Fournisseurs de connexion qui ouvrent une fenêtre et répondent par `window.opener`.
const AUTH_POPUP_HOSTS: &[&str] = &[
    "accounts.google.com",
    "appleid.apple.com",
    "login.microsoftonline.com",
    "login.live.com",
    "github.com/login",
    "discord.com/oauth2",
    "discord.com/api/oauth2",
    "www.facebook.com/dialog",
    "www.facebook.com/v",
    "twitter.com/i/oauth2",
    "x.com/i/oauth2",
    "api.twitter.com/oauth",
    "id.twitch.tv/oauth2",
    "www.paypal.com/connect",
    "www.paypal.com/checkoutnow",
    "auth0.com",
    "firebaseapp.com/__/auth",
    "accounts.spotify.com",
    "www.linkedin.com/oauth",
    "slack.com/oauth",
    "gitlab.com/oauth",
];

/// L'adresse est-elle une fenêtre de connexion (OAuth) à ouvrir telle quelle ?
fn is_auth_popup(url: &Url) -> bool {
    if url.scheme() != "https" {
        return false;
    }
    let Some(host) = url.host_str() else { return false };
    let target = format!("{host}{}", url.path());
    AUTH_POPUP_HOSTS.iter().any(|p| {
        let (p_host, p_path) = p.split_once('/').map_or((*p, ""), |(h, rest)| (h, rest));
        let host_ok = host == p_host || host.ends_with(&format!(".{p_host}"));
        host_ok && (p_path.is_empty() || target[host.len()..].trim_start_matches('/').starts_with(p_path))
    }) || url.path().contains("/oauth2/authorize") || url.path().contains("/oauth/authorize")
}

/// Faut-il ouvrir une vraie fenêtre séparée ? Seulement pour une connexion que le site ouvre en
/// fenêtre (taille précisée) : elle répond par `window.opener`. Un simple lien vers la même adresse
/// va dans un onglet, sinon il s'affichait dans un coin de l'écran, hors d'Explore.
/// WebKit ne donne pas toujours la taille : on s'en tient alors à l'adresse.
fn wants_popup(url: &Url, sized: bool) -> bool {
    is_auth_popup(url) && (sized || cfg!(not(windows)))
}

fn label(id: &str) -> String {
    let clean: String = id.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '-').collect();
    format!("tab-{clean}")
}

fn emit<S: Serialize + Clone>(app: &AppHandle, event: &str, payload: S) {
    let _ = app.emit(event, payload);
}

fn unique_path(dir: &Path, name: &str) -> PathBuf {
    let candidate = dir.join(name);
    if !candidate.exists() {
        return candidate;
    }
    let (stem, ext) = match name.rsplit_once('.') {
        Some((s, e)) if !s.is_empty() => (s.to_string(), format!(".{e}")),
        _ => (name.to_string(), String::new()),
    };
    (1..)
        .map(|n| dir.join(format!("{stem} ({n}){ext}")))
        .find(|p| !p.exists())
        .expect("suite infinie")
}

fn filename_from(url: &Url, suggested: &Path) -> String {
    suggested
        .file_name()
        .and_then(|n| n.to_str())
        .filter(|n| !n.is_empty())
        .map(str::to_string)
        .or_else(|| {
            url.path_segments()
                .and_then(|mut s| s.next_back().map(str::to_string))
                .filter(|s| !s.is_empty())
        })
        .unwrap_or_else(|| "telechargement".into())
        .replace(['/', '\\'], "_")
}

/// Asynchrone : sous Windows, créer une webview depuis une commande synchrone bloque le fil
/// principal (WebView2 attend la boucle de messages que la commande occupe). Tout se figeait alors :
/// la page ne chargeait pas et les boutons de la fenêtre ne répondaient plus.
#[tauri::command]
pub async fn tab_open(app: AppHandle, tabs: State<'_, Tabs>, id: String, url: String, private: bool) -> Result<(), String> {
    let url = Url::parse(&url).map_err(|e| e.to_string())?;
    let window = app.get_window("main").ok_or("fenêtre introuvable")?;

    // Onglet réveillé alors que son téléchargement continue : sa webview existe encore.
    let kept = tabs.closing.lock().remove(&id);
    if let Some(webview) = kept {
        if webview.url().ok().as_ref() != Some(&url) {
            webview.navigate(url.clone()).map_err(|e| e.to_string())?;
        }
        tabs.insert(id.clone(), webview);
        emit(&app, "tab:loaded", TabPayload { id, url: Some(url.to_string()), title: None });
        return Ok(());
    }

    let mut builder = WebviewBuilder::new(label(&id), WebviewUrl::External(url))
        .proxy_url(tabs.proxy.clone())
        .incognito(private)
        .initialization_script(SHORTCUT_BRIDGE)
        .initialization_script(PASSWORD_BRIDGE)
        .initialization_script(AMBIENT_BRIDGE)
        .on_page_load({
            let (app, id) = (app.clone(), id.clone());
            // Dernière page chargée : le site d'un mot de passe saisi avant de la quitter.
            let shown: std::sync::Arc<Mutex<Option<url::Url>>> = Default::default();
            move |webview, payload| {
                let event = match payload.event() {
                    PageLoadEvent::Started => {
                        recover_offer(app.clone(), id.clone(), webview.clone(), shown.lock().clone());
                        "tab:loading"
                    }
                    PageLoadEvent::Finished => {
                        *shown.lock() = Some(payload.url().clone());
                        "tab:loaded"
                    }
                };
                emit(&app, event, TabPayload { id: id.clone(), url: Some(payload.url().to_string()), title: None });
            }
        })
        .on_document_title_changed({
            let (app, id) = (app.clone(), id.clone());
            move |webview, title| {
                // Les SPA (YouTube…) changent d'URL sans recharger : on la relit ici.
                let url = webview.url().ok().map(|u| u.to_string());
                emit(&app, "tab:title", TabPayload { id: id.clone(), url, title: Some(title) });
            }
        })
        .on_navigation({
            let (app, id) = (app.clone(), id.clone());
            move |url| {
                if url.scheme() == "explore" {
                    emit(&app, "tab:internal", TabPayload { id: id.clone(), url: Some(url.to_string()), title: None });
                    return false;
                }
                // Lien vers un PDF : le lecteur d'Explore plutôt que celui du moteur web (ou un téléchargement).
                if crate::pdf::intercept(url) {
                    emit(&app, "tab:internal", TabPayload { id: id.clone(), url: Some(crate::pdf::viewer_url(url)), title: None });
                    return false;
                }
                true
            }
        })
        .on_new_window({
            let (app, id) = (app.clone(), id.clone());
            move |url, features| {
                emit(&app, "tab:request", OpenRequest { url: url.to_string(), opener: id.clone() });
                if let Some(combo) = url.as_str().strip_prefix("explore://shortcut/") {
                    emit(&app, "tab:shortcut", combo.to_string());
                } else if url.scheme() == "explore" && url.host_str() == Some("password") {
                    if let Some(webview) = app.state::<Tabs>().webview(&id) {
                        password_request(&app, &id, &webview, &url);
                    }
                } else if wants_popup(&url, features.size().is_some()) {
                    // Vraie fenêtre liée à la page : elle garde `window.opener` pour renvoyer
                    // le résultat de la connexion (sinon « Se connecter avec Google » échoue).
                    emit(&app, "tab:window", OpenRequest { url: url.to_string(), opener: id.clone() });
                    return NewWindowResponse::Allow;
                } else {
                    emit(&app, "tab:open", OpenRequest { url: url.to_string(), opener: id.clone() });
                }
                NewWindowResponse::Deny
            }
        })
        .on_download({
            let (app, id) = (app.clone(), id.clone());
            move |_, event| {
                match event {
                    DownloadEvent::Requested { url, destination } => {
                        let dir = app.path().download_dir().unwrap_or_else(|_| std::env::temp_dir());
                        let filename = filename_from(&url, destination);
                        *destination = unique_path(&dir, &filename);
                        app.state::<Tabs>().downloads.lock().start(&id);
                        emit(&app, "download", DownloadPayload {
                            url: url.to_string(),
                            path: Some(destination.to_string_lossy().into()),
                            filename,
                            state: "progressing",
                            size: None,
                        });
                    }
                    DownloadEvent::Finished { url, path, success } => {
                        let filename = path
                            .as_ref()
                            .and_then(|p| p.file_name())
                            .map(|n| n.to_string_lossy().into_owned())
                            .unwrap_or_default();
                        let size = path.as_ref().and_then(|p| std::fs::metadata(p).ok()).map(|m| m.len());
                        emit(&app, "download", DownloadPayload {
                            url: url.to_string(),
                            path: path.map(|p| p.to_string_lossy().into()),
                            filename,
                            state: if success { "completed" } else { "failed" },
                            size,
                        });
                        app.state::<Tabs>().download_finished(&id);
                    }
                    _ => {}
                }
                true
            }
        });

    // Profil web séparé de celui de l'interface : effacer les données de
    // navigation ne touche pas aux réglages de l'application.
    if !private {
        if let Ok(dir) = app.path().app_data_dir() {
            builder = builder.data_directory(dir.join("web"));
        }
        #[cfg(target_os = "macos")]
        {
            builder = builder.profile_identifier(*b"explore-web-prof");
        }
    }

    let webview = window
        .add_child(builder, LogicalPosition::new(0.0, 0.0), LogicalSize::new(1.0, 1.0))
        .map_err(|e| e.to_string())?;
    let _ = webview.hide();
    #[cfg(windows)]
    watch_progress(&app, &webview);
    tabs.insert(id, webview);
    Ok(())
}

#[tauri::command]
pub fn tab_navigate(tabs: State<Tabs>, id: String, url: String) -> Result<(), String> {
    let url = Url::parse(&url).map_err(|e| e.to_string())?;
    let guard = tabs.tabs.lock();
    let tab = guard.get(&id).ok_or("onglet inconnu")?;
    tab.webview.navigate(url).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn tab_close(tabs: State<Tabs>, id: String) {
    let Some(Tab { webview, .. }) = tabs.tabs.lock().remove(&id) else { return };
    let downloads = tabs.downloads.lock();
    if downloads.busy(&id) {
        let _ = webview.hide();
        let _ = webview.eval("document.querySelectorAll('video,audio').forEach((m) => m.pause())");
        tabs.closing.lock().insert(id, webview);
    } else {
        let _ = webview.close();
    }
}

#[cfg(windows)]
#[derive(Clone, Serialize)]
struct ProgressPayload {
    url: String,
    received: i64,
    /// Taille totale, si le serveur l'annonce.
    total: Option<i64>,
}

/// Avancement des téléchargements (WebView2) : octets reçus, deux fois par seconde au plus.
#[cfg(windows)]
fn watch_progress(app: &AppHandle, webview: &Webview) {
    use std::time::{Duration, Instant};
    use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2_4;
    use webview2_com::{take_pwstr, BytesReceivedChangedEventHandler, DownloadStartingEventHandler};
    use windows::core::{Interface, PWSTR};

    let app = app.clone();
    let _ = webview.with_webview(move |w| {
        let watch = || -> windows::core::Result<()> {
            let core: ICoreWebView2_4 = unsafe { w.controller().CoreWebView2() }?.cast()?;
            let handler = DownloadStartingEventHandler::create(Box::new(move |_, args| {
                let Some(args) = args else { return Ok(()) };
                let operation = unsafe { args.DownloadOperation() }?;
                let mut uri = PWSTR::null();
                unsafe { operation.Uri(&mut uri) }?;
                // Même écriture de l'adresse que l'évènement `download`.
                let uri = take_pwstr(uri);
                let url = Url::parse(&uri).map(|u| u.to_string()).unwrap_or(uri);
                let app = app.clone();
                let mut last: Option<Instant> = None;
                let progress = BytesReceivedChangedEventHandler::create(Box::new(move |operation, _| {
                    let Some(operation) = operation else { return Ok(()) };
                    if last.is_some_and(|t| t.elapsed() < Duration::from_millis(500)) {
                        return Ok(());
                    }
                    last = Some(Instant::now());
                    let (mut received, mut total) = (0, 0);
                    unsafe {
                        operation.BytesReceived(&mut received)?;
                        operation.TotalBytesToReceive(&mut total)?;
                    }
                    emit(&app, "download:progress", ProgressPayload { url: url.clone(), received, total: (total > 0).then_some(total) });
                    Ok(())
                }));
                let mut token = 0;
                unsafe { operation.add_BytesReceivedChanged(&progress, &mut token) }
            }));
            let mut token = 0;
            unsafe { core.add_DownloadStarting(&handler, &mut token) }
        };
        if let Err(e) = watch() {
            log::error!("avancement des téléchargements : {e}");
        }
    });
}

#[tauri::command]
pub fn tab_url(tabs: State<Tabs>, id: String) -> Option<String> {
    tabs.tabs.lock().get(&id)?.webview.url().ok().map(|u| u.to_string())
}

#[derive(Deserialize)]
pub struct TabRect {
    id: String,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

/// Place une webview. `scale` : pixels physiques par pixel de l'interface. Sous Windows il faut
/// convertir nous-mêmes : la taille du texte réglée dans Windows agrandit l'interface, et Tauri ne
/// compte que l'échelle de l'écran ; la page se retrouvait décalée et trop petite.
fn place(webview: &Webview, r: &TabRect, scale: f64) {
    let (width, height) = (r.width.max(1.0), r.height.max(1.0));
    let bounds = if cfg!(windows) && scale > 0.0 {
        let (x, y, width, height) = physical(r.x, r.y, width, height, scale);
        Rect { position: PhysicalPosition::new(x, y).into(), size: PhysicalSize::new(width, height).into() }
    } else {
        Rect { position: LogicalPosition::new(r.x, r.y).into(), size: LogicalSize::new(width, height).into() }
    };
    let _ = webview.set_bounds(bounds);
}

/// Les bords sont arrondis, pas la taille : pas de liseré d'un pixel entre la page et l'interface.
fn physical(x: f64, y: f64, width: f64, height: f64, scale: f64) -> (i32, i32, u32, u32) {
    let px = |v: f64| (v * scale).round() as i32;
    (px(x), px(y), (px(x + width) - px(x)).max(1) as u32, (px(y + height) - px(y)).max(1) as u32)
}

/// Affiche les onglets listés aux positions données et masque tous les autres.
#[tauri::command]
pub fn tabs_layout(tabs: State<Tabs>, visible: Vec<TabRect>, scale: f64) {
    let mut guard = tabs.tabs.lock();
    for (id, tab) in guard.iter_mut() {
        match visible.iter().find(|r| &r.id == id) {
            Some(r) => {
                place(&tab.webview, r, scale);
                if !tab.visible {
                    let _ = tab.webview.show();
                    tab.visible = true;
                }
            }
            None if tab.visible => {
                let _ = tab.webview.hide();
                tab.visible = false;
            }
            None => {}
        }
    }
    *tabs.layout.lock() = Layout { visible, scale };
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum TabAction {
    Back,
    Forward,
    Reload,
    Stop,
    Focus,
    Devtools,
    Zoom { level: f64 },
    Mute { muted: bool },
    PictureInPicture,
    Reader { dark: bool },
    Find { query: String, backwards: bool },
}

const READER_SCRIPT: &str = r#"
(() => {
  const root = document.querySelector('article') || document.querySelector('[role="main"]') || document.querySelector('main') || document.body;
  const clone = root.cloneNode(true);
  clone.querySelectorAll('script,style,iframe,nav,aside,form,button,[aria-hidden="true"]').forEach((n) => n.remove());
  const title = document.title;
  document.documentElement.innerHTML = '<head><meta charset="utf-8"><title></title></head><body><main></main></body>';
  document.title = title;
  const style = document.createElement('style');
  style.textContent = `
    :root { color-scheme: __SCHEME__; }
    body { margin: 0; background: __BG__; color: __FG__; font: 19px/1.65 Charter, 'Iowan Old Style', Georgia, serif; }
    main { max-width: 68ch; margin: 0 auto; padding: 72px 24px 120px; }
    h1 { font: 600 2.1em/1.2 system-ui, sans-serif; letter-spacing: -0.01em; margin: 0 0 1.2em; }
    img, video, figure { max-width: 100%; height: auto; }
    a { color: inherit; }
    pre, code { font-size: 0.85em; }`;
  document.head.appendChild(style);
  const main = document.querySelector('main');
  const h1 = document.createElement('h1');
  h1.textContent = title;
  main.append(h1, ...clone.childNodes);
})();
"#;

#[tauri::command]
pub fn tab_action(tabs: State<Tabs>, id: String, action: TabAction) -> Result<(), String> {
    let guard = tabs.tabs.lock();
    let wv = &guard.get(&id).ok_or("onglet inconnu")?.webview;
    let result = match action {
        TabAction::Back => wv.eval("history.back()"),
        TabAction::Forward => wv.eval("history.forward()"),
        TabAction::Reload => wv.reload(),
        TabAction::Stop => wv.eval("window.stop()"),
        TabAction::Focus => wv.set_focus(),
        TabAction::Devtools => {
            wv.open_devtools();
            Ok(())
        }
        TabAction::Zoom { level } => wv.set_zoom(level.clamp(0.25, 5.0)),
        TabAction::Mute { muted } => wv.eval(format!(
            "(() => {{ const m = {muted}; window.__exploreMuted = m; \
             const apply = () => document.querySelectorAll('video,audio').forEach(e => e.muted = m); apply(); \
             if (!window.__exploreMuteObs) {{ window.__exploreMuteObs = new MutationObserver(() => window.__exploreMuted && apply()); \
             window.__exploreMuteObs.observe(document.documentElement, {{ childList: true, subtree: true }}); }} }})()"
        )),
        TabAction::PictureInPicture => wv.eval(
            "(async () => { const v = [...document.querySelectorAll('video')].find(v => !v.paused) || document.querySelector('video'); \
             if (!v) return; try { if (document.pictureInPictureElement) await document.exitPictureInPicture(); \
             else if (v.requestPictureInPicture) await v.requestPictureInPicture(); \
             else if (v.webkitSetPresentationMode) v.webkitSetPresentationMode('picture-in-picture'); } catch (e) {} })()",
        ),
        TabAction::Reader { dark } => {
            let (scheme, bg, fg) = if dark { ("dark", "#161616", "#e4e4e1") } else { ("light", "#fbfbf9", "#1c1c1a") };
            wv.eval(READER_SCRIPT.replace("__SCHEME__", scheme).replace("__BG__", bg).replace("__FG__", fg))
        }
        TabAction::Find { query, backwards } => {
            let query = serde_json::to_string(&query).unwrap_or_default();
            wv.eval(format!("window.find({query}, false, {backwards}, true)"))
        }
    };
    result.map_err(|e| e.to_string())
}

/// Efface cookies, cache et stockage des sites (pas les réglages de l'app).
#[tauri::command]
pub fn clear_browsing_data(app: AppHandle, tabs: State<Tabs>) -> Result<(), String> {
    let guard = tabs.tabs.lock();
    if let Some(tab) = guard.values().next() {
        return tab.webview.clear_all_browsing_data().map_err(|e| e.to_string());
    }
    drop(guard);
    // Aucun onglet web ouvert : on supprime directement le profil sur disque.
    if let Ok(dir) = app.path().app_data_dir() {
        let _ = std::fs::remove_dir_all(dir.join("web"));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn auth_popups_are_recognised() {
        let p = |u: &str| is_auth_popup(&Url::parse(u).unwrap());
        assert!(p("https://accounts.google.com/o/oauth2/v2/auth?client_id=x"));
        assert!(p("https://github.com/login/oauth/authorize?x=1"));
        assert!(p("https://discord.com/oauth2/authorize?x=1"));
        assert!(p("https://myapp.firebaseapp.com/__/auth/handler"));
        assert!(p("https://sso.example.com/oauth2/authorize"));
        assert!(!p("https://github.com/explore"));
        assert!(!p("https://evil-accounts.google.com.io/"));
        assert!(!p("http://accounts.google.com/"));
        assert!(!p("https://ads.example.com/popup"));
    }

    #[test]
    fn plain_links_to_login_pages_open_in_a_tab_on_windows() {
        let login = Url::parse("https://github.com/login").unwrap();
        assert!(wants_popup(&login, true));
        assert_eq!(wants_popup(&login, false), cfg!(not(windows)));
        assert!(!wants_popup(&Url::parse("https://example.com/").unwrap(), true));
    }

    #[test]
    fn a_tab_stays_busy_until_its_last_download() {
        let mut d = Downloads::default();
        assert!(!d.busy("a"));
        d.start("a");
        d.start("a");
        d.start("b");
        assert!(!d.finish("a"));
        assert!(d.busy("a"));
        assert!(d.finish("a"));
        assert!(!d.busy("a"));
        assert!(d.busy("b"));
    }

    #[test]
    fn physical_bounds_follow_the_interface_scale() {
        assert_eq!(physical(232.0, 45.0, 796.0, 734.0, 1.0), (232, 45, 796, 734));
        // Écran à 125 % et texte à 120 % : 1,5 pixel physique par pixel de l'interface.
        assert_eq!(physical(232.0, 45.0, 796.0, 734.0, 1.5), (348, 68, 1194, 1101));
    }

    #[test]
    fn labels_are_sanitized() {
        assert_eq!(label("abc-1"), "tab-abc-1");
        assert_eq!(label("a/b c"), "tab-abc");
    }

    #[test]
    fn download_names() {
        let url = Url::parse("https://x.org/files/report.pdf?dl=1").unwrap();
        assert_eq!(filename_from(&url, Path::new("")), "report.pdf");
        assert_eq!(filename_from(&url, Path::new("/tmp/Suggested.zip")), "Suggested.zip");
        let bare = Url::parse("https://x.org/").unwrap();
        assert_eq!(filename_from(&bare, Path::new("")), "telechargement");
    }

    #[test]
    fn unique_paths_do_not_overwrite() {
        let dir = std::env::temp_dir().join(format!("explore-dl-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("a.txt"), "").unwrap();
        assert_eq!(unique_path(&dir, "a.txt"), dir.join("a (1).txt"));
        assert_eq!(unique_path(&dir, "b.txt"), dir.join("b.txt"));
    }
}

#[cfg(test)]
mod password_tests {
    use super::{ambient_color, site_matches};

    #[test]
    fn ambient_color_is_strict_hex() {
        assert_eq!(ambient_color("#FF0080").as_deref(), Some("#ff0080"));
        assert_eq!(ambient_color(""), None);
        assert_eq!(ambient_color("#ff00"), None);
        assert_eq!(ambient_color("red;xxx"), None);
    }

    #[test]
    fn matches_same_site_and_subdomains_only() {
        assert!(site_matches("github.com", "github.com"));
        assert!(site_matches("https://www.github.com/login", "github.com"));
        assert!(site_matches("github.com", "gist.github.com"));
        assert!(!site_matches("github.com", "evilgithub.com"));
        assert!(!site_matches("github.com", "github.com.evil.io"));
        assert!(!site_matches("", "github.com"));
    }
}
