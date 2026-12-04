//! Bouclier : blocage des domaines publicitaires / traqueurs et routage VPN.
//!
//! Le blocage se fait au niveau du nom d'hôte, dans le proxy local par lequel
//! passent tous les onglets (voir `proxy.rs`). C'est le même principe qu'un
//! bloqueur DNS : indépendant du moteur web (WebView2, WebKit, WebKitGTK).

use parking_lot::RwLock;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::time::{Duration, SystemTime};
use tauri::{AppHandle, Emitter, State};

/// Liste distante (Peter Lowe, ~3 500 domaines, mise à jour régulière).
const REMOTE_LIST: &str =
    "https://pgl.yoyo.org/adservers/serverlist.php?hostformat=nohtml&showintro=0&mimetype=plaintext";
const REFRESH_AFTER: Duration = Duration::from_secs(7 * 24 * 3600);

/// Liste minimale embarquée : active dès le premier lancement, même hors ligne.
const BUILTIN: &[&str] = &[
    "doubleclick.net",
    "googlesyndication.com",
    "googleadservices.com",
    "adservice.google.com",
    "pagead2.googlesyndication.com",
    "google-analytics.com",
    "googletagservices.com",
    "adnxs.com",
    "criteo.com",
    "criteo.net",
    "taboola.com",
    "outbrain.com",
    "scorecardresearch.com",
    "quantserve.com",
    "moatads.com",
    "amazon-adsystem.com",
    "ads.yahoo.com",
    "adsrvr.org",
    "rubiconproject.com",
    "pubmatic.com",
    "openx.net",
    "casalemedia.com",
    "smartadserver.com",
    "hotjar.com",
    "mouseflow.com",
    "zedo.com",
    "popads.net",
    "propellerads.com",
];

/// Domaines jamais routés via le VPN (comme dans la version Electron).
const VPN_BYPASS: &[&str] = &["localhost", "127.0.0.1", "google.com", "gstatic.com", "duckduckgo.com", "flagcdn.com"];

/// Serveurs proxy proposés par le panneau VPN.
pub const VPN_SERVERS: &[(&str, &str)] = &[
    ("fr", "51.15.227.220:3128"),
    ("us", "198.27.74.14:80"),
    ("uk", "8.26.94.3:80"),
    ("jp", "163.43.24.116:8080"),
    ("de", "78.46.200.216:3128"),
    ("ca", "104.254.244.14:80"),
    ("au", "103.111.53.146:80"),
];

#[derive(Default, Serialize, Deserialize)]
struct Persisted {
    enabled: Option<bool>,
    #[serde(default)]
    user_domains: Vec<String>,
}

pub struct Shield {
    enabled: AtomicBool,
    list: RwLock<HashSet<String>>,
    user: RwLock<HashSet<String>>,
    blocked: AtomicU64,
    upstream: RwLock<Option<String>>,
    /// Le serveur VPN n'a pas répondu : il est coupé et l'interface doit le dire.
    vpn_failed: AtomicBool,
    config_path: PathBuf,
    cache_path: PathBuf,
}

impl Shield {
    pub fn load(data_dir: PathBuf) -> Self {
        let config_path = data_dir.join("shield.json");
        let cache_path = data_dir.join("blocklist.txt");
        let persisted: Persisted = std::fs::read_to_string(&config_path)
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default();

        let mut list: HashSet<String> = BUILTIN.iter().map(|s| s.to_string()).collect();
        if let Ok(cached) = std::fs::read_to_string(&cache_path) {
            list.extend(parse_list(&cached));
        }

        Self {
            enabled: AtomicBool::new(persisted.enabled.unwrap_or(true)),
            list: RwLock::new(list),
            user: RwLock::new(persisted.user_domains.into_iter().collect()),
            blocked: AtomicU64::new(0),
            upstream: RwLock::new(None),
            vpn_failed: AtomicBool::new(false),
            config_path,
            cache_path,
        }
    }

    /// Vrai si l'hôte (ou un de ses domaines parents) est bloqué.
    pub fn should_block(&self, host: &str) -> bool {
        if !self.enabled.load(Ordering::Relaxed) {
            return false;
        }
        let host = host.trim_end_matches('.').to_ascii_lowercase();
        let list = self.list.read();
        let user = self.user.read();
        let mut candidate = host.as_str();
        loop {
            if list.contains(candidate) || user.contains(candidate) {
                self.blocked.fetch_add(1, Ordering::Relaxed);
                return true;
            }
            match candidate.find('.') {
                Some(i) => candidate = &candidate[i + 1..],
                None => return false,
            }
        }
    }

    /// Proxy amont à utiliser pour cet hôte, si le VPN est actif.
    pub fn upstream_for(&self, host: &str) -> Option<String> {
        let upstream = self.upstream.read().clone()?;
        let host = host.to_ascii_lowercase();
        let bypass = VPN_BYPASS
            .iter()
            .any(|d| host == *d || host.ends_with(&format!(".{d}")));
        (!bypass).then_some(upstream)
    }

    /// Le serveur VPN `upstream` ne répond plus : on repasse en connexion directe
    /// (un onglet bloqué sur un serveur mort ne charge plus rien) et on prévient l'interface.
    pub fn upstream_failed(&self, upstream: &str) {
        let mut current = self.upstream.write();
        if current.as_deref() == Some(upstream) {
            *current = None;
            self.vpn_failed.store(true, Ordering::Relaxed);
        }
    }

    #[cfg(test)]
    pub fn set_upstream_for_test(&self, upstream: Option<String>) {
        *self.upstream.write() = upstream;
    }

    #[cfg(test)]
    pub fn vpn_active(&self) -> bool {
        self.upstream.read().is_some()
    }

    pub fn blocked_count(&self) -> u64 {
        self.blocked.load(Ordering::Relaxed)
    }

    fn persist(&self) {
        let data = Persisted {
            enabled: Some(self.enabled.load(Ordering::Relaxed)),
            user_domains: self.user.read().iter().cloned().collect(),
        };
        if let Ok(json) = serde_json::to_string_pretty(&data) {
            let _ = std::fs::write(&self.config_path, json);
        }
    }

    /// Télécharge la liste distante si le cache est absent ou trop vieux.
    pub async fn refresh(&self) {
        let fresh = std::fs::metadata(&self.cache_path)
            .and_then(|m| m.modified())
            .ok()
            .and_then(|t| SystemTime::now().duration_since(t).ok())
            .is_some_and(|age| age < REFRESH_AFTER);
        if fresh {
            return;
        }
        let Ok(response) = reqwest::get(REMOTE_LIST).await else { return };
        let Ok(body) = response.text().await else { return };
        let parsed: Vec<String> = parse_list(&body).collect();
        if parsed.len() < 100 {
            return; // réponse suspecte, on garde l'existant
        }
        let _ = std::fs::write(&self.cache_path, &body);
        self.list.write().extend(parsed);
    }
}

fn parse_list(text: &str) -> impl Iterator<Item = String> + '_ {
    text.lines()
        .map(|l| l.split('#').next().unwrap_or("").trim())
        .filter(|l| !l.is_empty() && l.contains('.') && !l.contains(' '))
        .map(|l| l.to_ascii_lowercase())
}

/// Émet le compteur de requêtes bloquées vers l'UI quand il change.
pub fn spawn_stats(app: AppHandle, shield: std::sync::Arc<Shield>) {
    tauri::async_runtime::spawn(async move {
        let mut last = 0;
        loop {
            tokio::time::sleep(Duration::from_millis(800)).await;
            if shield.vpn_failed.swap(false, Ordering::Relaxed) {
                let _ = app.emit("vpn:down", ());
            }
            let now = shield.blocked_count();
            if now != last {
                last = now;
                let _ = app.emit("shield:stats", now);
            }
        }
    });
}

// ── Commandes ───────────────────────────────────────────────────────────────

type ShieldState<'a> = State<'a, std::sync::Arc<Shield>>;

#[derive(Serialize)]
pub struct ShieldInfo {
    enabled: bool,
    blocked: u64,
    list_size: usize,
    user_domains: Vec<String>,
}

#[tauri::command]
pub fn shield_info(shield: ShieldState) -> ShieldInfo {
    let mut user_domains: Vec<String> = shield.user.read().iter().cloned().collect();
    user_domains.sort();
    ShieldInfo {
        enabled: shield.enabled.load(Ordering::Relaxed),
        blocked: shield.blocked_count(),
        list_size: shield.list.read().len(),
        user_domains,
    }
}

#[tauri::command]
pub fn shield_set_enabled(shield: ShieldState, enabled: bool) {
    shield.enabled.store(enabled, Ordering::Relaxed);
    shield.persist();
}

#[tauri::command]
pub fn shield_block_domain(shield: ShieldState, domain: String) -> Result<(), String> {
    let domain = normalize_domain(&domain).ok_or("Domaine invalide")?;
    shield.user.write().insert(domain);
    shield.persist();
    Ok(())
}

#[tauri::command]
pub fn shield_unblock_domain(shield: ShieldState, domain: String) {
    shield.user.write().remove(&domain.to_ascii_lowercase());
    shield.persist();
}

/// Un serveur qui ne répond pas couperait tous les onglets : on le vérifie avant de l'activer.
pub async fn vpn_check(addr: &str) -> Result<(), String> {
    crate::proxy::probe_upstream(addr)
        .await
        .map_err(|_| "Ce serveur VPN ne répond pas. Essayez un autre pays.".to_string())
}

#[tauri::command]
pub async fn vpn_set(shield: State<'_, std::sync::Arc<Shield>>, country: Option<String>) -> Result<(), String> {
    let upstream = match country.as_deref() {
        None => None,
        Some(id) => {
            let addr = VPN_SERVERS
                .iter()
                .find(|(c, _)| *c == id)
                .map(|(_, addr)| addr.to_string())
                .ok_or("Pays inconnu")?;
            vpn_check(&addr).await?;
            Some(addr)
        }
    };
    *shield.upstream.write() = upstream;
    Ok(())
}

fn normalize_domain(input: &str) -> Option<String> {
    let input = input.trim();
    let host = url::Url::parse(input)
        .ok()
        .and_then(|u| u.host_str().map(str::to_string))
        .unwrap_or_else(|| input.to_string());
    let host = host.trim_start_matches("www.").to_ascii_lowercase();
    (host.contains('.') && host.chars().all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-'))
        .then_some(host)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn shield() -> Shield {
        let dir = std::env::temp_dir().join(format!("explore-shield-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        Shield::load(dir)
    }

    #[test]
    fn blocks_subdomains_of_listed_hosts() {
        let s = shield();
        assert!(s.should_block("stats.g.doubleclick.net"));
        assert!(s.should_block("DOUBLECLICK.NET."));
        assert!(!s.should_block("example.com"));
        assert!(!s.should_block("notdoubleclick.net"));
        assert_eq!(s.blocked_count(), 2);
    }

    #[test]
    fn disabled_shield_blocks_nothing() {
        let s = shield();
        s.enabled.store(false, Ordering::Relaxed);
        assert!(!s.should_block("doubleclick.net"));
    }

    #[test]
    fn vpn_bypass_keeps_search_direct() {
        let s = shield();
        *s.upstream.write() = Some("1.2.3.4:80".into());
        assert_eq!(s.upstream_for("www.google.com"), None);
        assert_eq!(s.upstream_for("example.org").as_deref(), Some("1.2.3.4:80"));
    }

    #[test]
    fn domain_normalization() {
        assert_eq!(normalize_domain("https://www.Ads.example.com/x").as_deref(), Some("ads.example.com"));
        assert_eq!(normalize_domain("nope"), None);
        assert_eq!(normalize_domain("bad domain.com"), None);
    }
}

/// Mesure la latence réelle (connexion TCP) de chaque serveur VPN.
#[tauri::command]
pub async fn vpn_ping() -> Vec<(String, Option<u64>)> {
    let handles: Vec<_> = VPN_SERVERS
        .iter()
        .map(|(id, addr)| {
            tokio::spawn(async move {
                let start = std::time::Instant::now();
                let ok = tokio::time::timeout(Duration::from_secs(3), tokio::net::TcpStream::connect(addr))
                    .await
                    .is_ok_and(|r| r.is_ok());
                (id.to_string(), ok.then(|| start.elapsed().as_millis() as u64))
            })
        })
        .collect();
    let mut out = Vec::new();
    for handle in handles {
        if let Ok(result) = handle.await {
            out.push(result);
        }
    }
    out
}
