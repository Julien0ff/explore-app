//! VPN : proxys publics par pays, pris dans une liste tenue à jour (proxyscrape) plutôt
//! qu'écrits en dur — les proxys gratuits meurent en quelques jours. Pour un pays, on teste
//! plusieurs serveurs en parallèle et on garde le premier qui ouvre un tunnel HTTPS.

use parking_lot::Mutex;
use serde::Deserialize;
use std::time::{Duration, Instant};
use tokio::task::JoinSet;

const LIST: &str = "https://api.proxyscrape.com/v4/free-proxy-list/get?request=display_proxies&protocol=http&proxy_format=ipport&format=json";
const LIST_TTL: Duration = Duration::from_secs(10 * 60);
/// Serveurs essayés à la fois pour un pays.
const TRIES: usize = 12;

#[derive(Deserialize)]
struct List {
    proxies: Vec<Entry>,
}

#[derive(Deserialize)]
struct Entry {
    ip: String,
    port: u16,
    #[serde(default)]
    alive: bool,
    /// Accepte `CONNECT` (indispensable pour les sites HTTPS).
    #[serde(default)]
    ssl: bool,
    #[serde(default)]
    uptime: f64,
    #[serde(default)]
    average_timeout: f64,
    #[serde(default)]
    ip_data: Option<IpData>,
}

#[derive(Deserialize)]
struct IpData {
    #[serde(rename = "countryCode", default)]
    country_code: String,
}

/// (pays ISO, ip:port)
type Servers = Vec<(String, String)>;

static CACHE: Mutex<Option<(Instant, Servers)>> = Mutex::new(None);

/// Code pays de la liste (ISO) pour un identifiant de l'interface.
fn iso(country: &str) -> String {
    match country {
        "uk" => "GB".into(),
        c => c.to_ascii_uppercase(),
    }
}

/// Serveurs (pays ISO, ip:port) vivants et compatibles HTTPS, les plus fiables d'abord.
async fn list() -> Servers {
    if let Some((at, list)) = CACHE.lock().as_ref() {
        if at.elapsed() < LIST_TTL {
            return list.clone();
        }
    }
    let fetched = async {
        let client = reqwest::Client::builder().timeout(Duration::from_secs(10)).build().ok()?;
        let list: List = client.get(LIST).send().await.ok()?.json().await.ok()?;
        let mut entries: Vec<Entry> = list.proxies.into_iter().filter(|e| e.alive && e.ssl).collect();
        entries.sort_by(|a, b| b.uptime.total_cmp(&a.uptime).then(a.average_timeout.total_cmp(&b.average_timeout)));
        Some(
            entries
                .into_iter()
                .filter_map(|e| Some((e.ip_data?.country_code, format!("{}:{}", e.ip, e.port))))
                .collect::<Vec<_>>(),
        )
    }
    .await;
    match fetched {
        Some(list) if !list.is_empty() => {
            *CACHE.lock() = Some((Instant::now(), list.clone()));
            list
        }
        _ => Vec::new(),
    }
}

async fn candidates(country: &str) -> Vec<String> {
    let code = iso(country);
    let mut out: Vec<String> = list().await.into_iter().filter(|(c, _)| *c == code).map(|(_, a)| a).take(TRIES).collect();
    // Serveur de secours écrit en dur, s'il existe encore.
    if let Some((_, addr)) = crate::shield::VPN_SERVERS.iter().find(|(c, _)| *c == country) {
        out.push(addr.to_string());
    }
    out
}

/// Premier serveur du pays qui ouvre un tunnel HTTPS.
pub async fn pick(country: &str) -> Result<String, String> {
    let mut tries = JoinSet::new();
    for addr in candidates(country).await {
        tries.spawn(async move { crate::proxy::probe_upstream(&addr).await.map(|_| addr) });
    }
    while let Some(result) = tries.join_next().await {
        if let Ok(Ok(addr)) = result {
            tries.abort_all();
            return Ok(addr);
        }
    }
    Err("Aucun serveur VPN ne répond pour ce pays en ce moment. Essayez un autre pays.".into())
}

/// Latence du serveur le plus fiable de chaque pays (`None` : aucun serveur).
pub async fn ping(countries: &[&str]) -> Vec<(String, Option<u64>)> {
    let mut set = JoinSet::new();
    for &country in countries {
        let first = candidates(country).await.into_iter().next();
        let country = country.to_string();
        set.spawn(async move {
            let ms = match first {
                Some(addr) => {
                    let start = Instant::now();
                    tokio::time::timeout(Duration::from_secs(3), tokio::net::TcpStream::connect(addr))
                        .await
                        .is_ok_and(|r| r.is_ok())
                        .then(|| start.elapsed().as_millis() as u64)
                }
                None => None,
            };
            (country, ms)
        });
    }
    let mut out = Vec::new();
    while let Some(Ok(r)) = set.join_next().await {
        out.push(r);
    }
    out
}
