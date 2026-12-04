//! Proxy HTTP local (127.0.0.1, port aléatoire) utilisé par tous les onglets.
//!
//! - `CONNECT host:port` (HTTPS) : tunnel TCP brut, rien n'est déchiffré.
//! - Requêtes HTTP en clair : relayées avec `Connection: close`.
//!
//! À chaque connexion, le bouclier décide si l'hôte est bloqué, puis on
//! se connecte soit directement, soit via le proxy VPN amont.

use crate::shield::Shield;
use std::io;
use std::sync::Arc;
use std::time::Duration;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};

const MAX_HEAD: usize = 64 * 1024;
const CONNECT_TIMEOUT: Duration = Duration::from_secs(8);

/// Lie le port tout de suite (avant la création des webviews) et renvoie l'adresse.
pub fn start(shield: Arc<Shield>) -> io::Result<std::net::SocketAddr> {
    let std_listener = std::net::TcpListener::bind("127.0.0.1:0")?;
    std_listener.set_nonblocking(true)?;
    let addr = std_listener.local_addr()?;
    tauri::async_runtime::spawn(async move {
        let listener = match TcpListener::from_std(std_listener) {
            Ok(l) => l,
            Err(e) => {
                log::error!("proxy: {e}");
                return;
            }
        };
        loop {
            let Ok((stream, _)) = listener.accept().await else { continue };
            let shield = shield.clone();
            tokio::spawn(async move {
                let _ = handle(stream, shield).await;
            });
        }
    });
    Ok(addr)
}

async fn handle(mut client: TcpStream, shield: Arc<Shield>) -> io::Result<()> {
    client.set_nodelay(true)?;
    let (head, rest) = read_head(&mut client).await?;
    let head = std::str::from_utf8(&head).map_err(|_| invalid("en-tête non UTF-8"))?;
    let mut lines = head.split("\r\n");
    let request_line = lines.next().unwrap_or_default();
    let mut parts = request_line.split(' ');
    let (Some(method), Some(target)) = (parts.next(), parts.next()) else {
        return respond(&mut client, "400 Bad Request").await;
    };
    let version = parts.next().unwrap_or("HTTP/1.1");

    if method.eq_ignore_ascii_case("CONNECT") {
        let Some((host, port)) = split_host_port(target, 443) else {
            return respond(&mut client, "400 Bad Request").await;
        };
        if shield.should_block(&host) {
            return respond(&mut client, "403 Forbidden").await;
        }
        let mut server = match open_tunnel(&shield, &host, port).await {
            Ok(s) => s,
            Err(_) => return respond(&mut client, "502 Bad Gateway").await,
        };
        client.write_all(b"HTTP/1.1 200 Connection Established\r\n\r\n").await?;
        if !rest.is_empty() {
            server.write_all(&rest).await?;
        }
        tokio::io::copy_bidirectional(&mut client, &mut server).await?;
        return Ok(());
    }

    // HTTP en clair, cible en forme absolue : http://hote[:port]/chemin
    let Ok(url) = url::Url::parse(target) else {
        return respond(&mut client, "400 Bad Request").await;
    };
    let Some(host) = url.host_str().map(|h| h.trim_matches(['[', ']']).to_string()) else {
        return respond(&mut client, "400 Bad Request").await;
    };
    if shield.should_block(&host) {
        return respond(&mut client, "403 Forbidden").await;
    }
    let port = url.port_or_known_default().unwrap_or(80);

    let mut forwarded = String::with_capacity(head.len());
    let via_upstream = match shield.upstream_for(&host) {
        Some(upstream) => match connect(&upstream).await {
            Ok(server) => Some(server),
            Err(_) => {
                shield.upstream_failed(&upstream);
                None
            }
        },
        None => None,
    };
    let (mut server, request_target) = match via_upstream {
        Some(server) => (Ok(server), target.to_string()),
        None => {
            let mut origin = url.path().to_string();
            if let Some(q) = url.query() {
                origin.push('?');
                origin.push_str(q);
            }
            (connect(&format_addr(&host, port)).await, origin)
        }
    };
    let Ok(server) = server.as_mut() else {
        return respond(&mut client, "502 Bad Gateway").await;
    };
    forwarded.push_str(&format!("{method} {request_target} {version}\r\n"));
    for line in lines.filter(|l| !l.is_empty()) {
        let name = line.split(':').next().unwrap_or_default().trim().to_ascii_lowercase();
        if matches!(name.as_str(), "proxy-connection" | "proxy-authorization" | "connection" | "keep-alive") {
            continue;
        }
        forwarded.push_str(line);
        forwarded.push_str("\r\n");
    }
    forwarded.push_str("Connection: close\r\n\r\n");
    server.write_all(forwarded.as_bytes()).await?;
    if !rest.is_empty() {
        server.write_all(&rest).await?;
    }
    tokio::io::copy_bidirectional(&mut client, server).await?;
    Ok(())
}

async fn open_tunnel(shield: &Shield, host: &str, port: u16) -> io::Result<TcpStream> {
    let Some(upstream) = shield.upstream_for(host) else {
        return connect(&format_addr(host, port)).await;
    };
    match tunnel_via(&upstream, host, port).await {
        Ok(stream) => Ok(stream),
        Err(_) => {
            // Serveur VPN muet ou qui refuse : connexion directe plutôt qu'une page blanche.
            shield.upstream_failed(&upstream);
            connect(&format_addr(host, port)).await
        }
    }
}

/// Vérifie qu'un proxy amont ouvre bien un tunnel vers un site connu.
pub async fn probe_upstream(upstream: &str) -> io::Result<()> {
    tokio::time::timeout(Duration::from_secs(8), tunnel_via(upstream, "www.example.com", 443))
        .await
        .map_err(|_| io::Error::new(io::ErrorKind::TimedOut, "délai dépassé"))?
        .map(drop)
}

async fn tunnel_via(upstream: &str, host: &str, port: u16) -> io::Result<TcpStream> {
    let mut stream = connect(upstream).await?;
    let authority = format_addr(host, port);
    stream
        .write_all(format!("CONNECT {authority} HTTP/1.1\r\nHost: {authority}\r\n\r\n").as_bytes())
        .await?;
    let (head, _) = tokio::time::timeout(CONNECT_TIMEOUT, read_head(&mut stream))
        .await
        .map_err(|_| io::Error::new(io::ErrorKind::TimedOut, "délai dépassé"))??;
    let status = String::from_utf8_lossy(&head);
    if status.split(' ').nth(1) != Some("200") {
        return Err(io::Error::other("le proxy VPN a refusé la connexion"));
    }
    Ok(stream)
}

/// Connexion « Happy Eyeballs » (RFC 8305) : les adresses du nom sont essayées en
/// parallèle, décalées de 250 ms, IPv6 et IPv4 alternées, et la première qui répond gagne.
/// Essayées l'une après l'autre, une IPv6 injoignable bloquait chaque connexion jusqu'au
/// délai maximal avant de passer à l'IPv4 : pages très lentes sur ces réseaux.
async fn connect(addr: &str) -> io::Result<TcpStream> {
    let addrs = tokio::time::timeout(CONNECT_TIMEOUT, tokio::net::lookup_host(addr))
        .await
        .map_err(|_| io::Error::new(io::ErrorKind::TimedOut, "résolution trop longue"))??;
    let ordered = interleave(addrs.collect());
    if ordered.is_empty() {
        return Err(io::Error::new(io::ErrorKind::NotFound, "aucune adresse"));
    }
    let mut attempts = tokio::task::JoinSet::new();
    for (i, target) in ordered.into_iter().enumerate() {
        attempts.spawn(async move {
            tokio::time::sleep(STAGGER * i as u32).await;
            tokio::time::timeout(CONNECT_TIMEOUT, TcpStream::connect(target))
                .await
                .map_err(|_| io::Error::new(io::ErrorKind::TimedOut, "délai dépassé"))?
        });
    }
    let mut last = io::Error::new(io::ErrorKind::TimedOut, "délai dépassé");
    while let Some(result) = attempts.join_next().await {
        match result {
            Ok(Ok(stream)) => {
                attempts.abort_all();
                stream.set_nodelay(true)?;
                return Ok(stream);
            }
            Ok(Err(e)) => last = e,
            Err(_) => {}
        }
    }
    Err(last)
}

const STAGGER: Duration = Duration::from_millis(250);

/// IPv6, IPv4, IPv6, IPv4… en gardant l'ordre du résolveur dans chaque famille.
fn interleave(addrs: Vec<std::net::SocketAddr>) -> Vec<std::net::SocketAddr> {
    let (v6, v4): (Vec<_>, Vec<_>) = addrs.into_iter().partition(|a| a.is_ipv6());
    let (mut v6, mut v4) = (v6.into_iter(), v4.into_iter());
    let mut out = Vec::new();
    loop {
        match (v6.next(), v4.next()) {
            (None, None) => return out,
            (a, b) => out.extend(a.into_iter().chain(b)),
        }
    }
}

async fn respond(client: &mut TcpStream, status: &str) -> io::Result<()> {
    client
        .write_all(format!("HTTP/1.1 {status}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").as_bytes())
        .await
}

/// Lit jusqu'à la fin des en-têtes. Renvoie (en-têtes, octets déjà lus après).
async fn read_head(stream: &mut TcpStream) -> io::Result<(Vec<u8>, Vec<u8>)> {
    let mut buf = Vec::with_capacity(2048);
    let mut chunk = [0u8; 4096];
    loop {
        let n = stream.read(&mut chunk).await?;
        if n == 0 {
            return Err(io::ErrorKind::UnexpectedEof.into());
        }
        let search_from = buf.len().saturating_sub(3);
        buf.extend_from_slice(&chunk[..n]);
        if let Some(pos) = buf[search_from..].windows(4).position(|w| w == b"\r\n\r\n") {
            let end = search_from + pos + 4;
            let rest = buf.split_off(end);
            buf.truncate(end - 4);
            return Ok((buf, rest));
        }
        if buf.len() > MAX_HEAD {
            return Err(invalid("en-têtes trop longs"));
        }
    }
}

fn split_host_port(authority: &str, default_port: u16) -> Option<(String, u16)> {
    if let Some(rest) = authority.strip_prefix('[') {
        // IPv6 : [::1]:443
        let (host, tail) = rest.split_once(']')?;
        let port = tail.strip_prefix(':').map_or(Some(default_port), |p| p.parse().ok())?;
        return Some((host.to_string(), port));
    }
    match authority.rsplit_once(':') {
        Some((host, port)) => Some((host.to_string(), port.parse().ok()?)),
        None => Some((authority.to_string(), default_port)),
    }
    .filter(|(h, _)| !h.is_empty())
}

fn format_addr(host: &str, port: u16) -> String {
    if host.contains(':') {
        format!("[{host}]:{port}")
    } else {
        format!("{host}:{port}")
    }
}

fn invalid(msg: &'static str) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, msg)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn interleaves_families() {
        let a = |s: &str| s.parse::<std::net::SocketAddr>().unwrap();
        let out = interleave(vec![a("[::1]:1"), a("[::2]:1"), a("1.1.1.1:1"), a("2.2.2.2:1"), a("3.3.3.3:1")]);
        assert_eq!(out, vec![a("[::1]:1"), a("1.1.1.1:1"), a("[::2]:1"), a("2.2.2.2:1"), a("3.3.3.3:1")]);
    }

    #[tokio::test]
    async fn connects_quickly_to_a_listening_address() {
        let ok = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = ok.local_addr().unwrap();
        let start = std::time::Instant::now();
        let s = connect(&addr.to_string()).await;
        assert!(s.is_ok());
        assert!(start.elapsed() < Duration::from_secs(2));
    }

    #[test]
    fn parses_authorities() {
        assert_eq!(split_host_port("example.com:443", 443), Some(("example.com".into(), 443)));
        assert_eq!(split_host_port("example.com", 80), Some(("example.com".into(), 80)));
        assert_eq!(split_host_port("[::1]:8443", 443), Some(("::1".into(), 8443)));
        assert_eq!(split_host_port(":443", 443), None);
        assert_eq!(split_host_port("example.com:abc", 443), None);
        assert_eq!(format_addr("::1", 443), "[::1]:443");
    }

    #[tokio::test]
    async fn blocked_connect_gets_403_and_allowed_one_is_tunnelled() {
        let dir = std::env::temp_dir().join(format!("explore-proxy-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let shield = Arc::new(Shield::load(dir));

        // Serveur « distant » factice qui renvoie ce qu'il reçoit.
        // 127.0.0.2 : hors de la liste des adresses qui contournent le VPN.
        let echo = TcpListener::bind("127.0.0.2:0").await.unwrap();
        let echo_addr = echo.local_addr().unwrap();
        tokio::spawn(async move {
            let (mut s, _) = echo.accept().await.unwrap();
            let mut b = [0u8; 5];
            s.read_exact(&mut b).await.unwrap();
            s.write_all(&b).await.unwrap();
        });

        let proxy = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let proxy_addr = proxy.local_addr().unwrap();
        let s2 = shield.clone();
        tokio::spawn(async move {
            loop {
                let (s, _) = proxy.accept().await.unwrap();
                let sh = s2.clone();
                tokio::spawn(async move { let _ = handle(s, sh).await; });
            }
        });

        let mut c = TcpStream::connect(proxy_addr).await.unwrap();
        c.write_all(b"CONNECT ads.doubleclick.net:443 HTTP/1.1\r\n\r\n").await.unwrap();
        let mut resp = String::new();
        c.read_to_string(&mut resp).await.unwrap();
        assert!(resp.starts_with("HTTP/1.1 403"), "{resp}");

        // VPN sur un serveur mort : connexion directe, et le VPN est coupé.
        shield.set_upstream_for_test(Some("127.0.0.1:1".into()));
        let mut c = TcpStream::connect(proxy_addr).await.unwrap();
        c.write_all(format!("CONNECT {echo_addr} HTTP/1.1\r\n\r\nhello").as_bytes()).await.unwrap();
        let mut buf = vec![0u8; 39 + 5];
        c.read_exact(&mut buf).await.unwrap();
        assert_eq!(&buf[..39], b"HTTP/1.1 200 Connection Established\r\n\r\n");
        assert_eq!(&buf[39..], b"hello");
        assert!(!shield.vpn_active());
    }
}
