//! Lecteur PDF d'Explore : le fichier passe par ici, en binaire brut, puis l'interface le dessine
//! (pdf.js) dans sa page explore://pdf. Le site ne voit qu'un téléchargement ordinaire.
use std::sync::LazyLock;
use std::time::Duration;

use tauri::ipc::Response;
use tauri::AppHandle;
use url::Url;

/// Au-delà, on laisse le fichier au téléchargement : la mémoire de l'interface n'est pas extensible.
const MAX_BYTES: usize = 300 * 1024 * 1024;

const UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

/// Sans proxy : sur mobile, et au bureau si le proxy local n'est pas joignable.
static DIRECT: LazyLock<reqwest::Client> = LazyLock::new(|| client(None));

fn client(proxy: Option<&Url>) -> reqwest::Client {
    let mut builder = reqwest::Client::builder()
        .user_agent(UA)
        .connect_timeout(Duration::from_secs(15))
        .timeout(Duration::from_secs(120));
    if let Some(proxy) = proxy.and_then(|p| reqwest::Proxy::all(p.as_str()).ok()) {
        builder = builder.proxy(proxy);
    }
    builder.build().expect("client HTTP")
}

/// Un PDF commence par « %PDF- », parfois après quelques octets de déchet (toléré par les lecteurs).
pub fn looks_like_pdf(bytes: &[u8]) -> bool {
    bytes[..bytes.len().min(1024)].windows(5).any(|w| w == b"%PDF-")
}

/// Réglage « Lecteur PDF d'Explore » : coupé, les PDF reprennent le chemin du moteur web.
static VIEWER: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(true);

#[tauri::command]
pub fn pdf_viewer_set(enabled: bool) {
    VIEWER.store(enabled, std::sync::atomic::Ordering::Relaxed);
}

/// Lien à ouvrir dans le lecteur, si le réglage est actif.
pub fn intercept(url: &Url) -> bool {
    VIEWER.load(std::sync::atomic::Ordering::Relaxed) && is_pdf_url(url)
}

/// Adresse qui désigne un PDF (lien direct). `#explore-raw` : l'utilisateur a demandé la page du site.
pub fn is_pdf_url(url: &Url) -> bool {
    matches!(url.scheme(), "http" | "https" | "file")
        && url.fragment() != Some("explore-raw")
        && url.path().to_ascii_lowercase().ends_with(".pdf")
}

/// Page du lecteur pour un PDF.
pub fn viewer_url(src: &Url) -> String {
    let encoded: String = url::form_urlencoded::byte_serialize(src.as_str().as_bytes()).collect();
    format!("explore://pdf?src={encoded}")
}

async fn read(app: &AppHandle, url: &Url) -> Result<Vec<u8>, String> {
    if url.scheme() == "file" {
        let path = url.to_file_path().map_err(|_| "chemin de fichier invalide".to_string())?;
        let size = std::fs::metadata(&path).map_err(|e| e.to_string())?.len();
        if size as usize > MAX_BYTES {
            return Err("fichier trop volumineux".into());
        }
        return std::fs::read(path).map_err(|e| e.to_string());
    }
    if !matches!(url.scheme(), "http" | "https") {
        return Err("adresse non prise en charge".into());
    }
    // Au bureau, par le proxy local : le bouclier et le VPN s'appliquent comme pour la page.
    #[cfg(desktop)]
    let proxied = {
        use tauri::Manager;
        app.try_state::<crate::tabs::Tabs>().map(|t| client(Some(&t.proxy)))
    };
    #[cfg(mobile)]
    let proxied: Option<reqwest::Client> = {
        let _ = app;
        None
    };
    let http = proxied.as_ref().unwrap_or(&DIRECT);
    let response = http
        .get(url.clone())
        .header("Accept", "application/pdf,*/*;q=0.8")
        .send()
        .await
        .map_err(|e| e.to_string())?
        .error_for_status()
        .map_err(|e| e.to_string())?;
    if response.content_length().is_some_and(|n| n as usize > MAX_BYTES) {
        return Err("fichier trop volumineux".into());
    }
    let bytes = response.bytes().await.map_err(|e| e.to_string())?;
    if bytes.len() > MAX_BYTES {
        return Err("fichier trop volumineux".into());
    }
    Ok(bytes.to_vec())
}

/// Contenu d'un PDF (en ligne ou sur le disque), en binaire brut.
#[tauri::command]
pub async fn pdf_fetch(app: AppHandle, url: String) -> Result<Response, String> {
    let url = Url::parse(&url).map_err(|e| e.to_string())?;
    let bytes = read(&app, &url).await?;
    if !looks_like_pdf(&bytes) {
        return Err("ce fichier n'est pas un PDF".into());
    }
    Ok(Response::new(bytes))
}

/// Nom de fichier proposé à l'enregistrement : sans séparateur de chemin, en .pdf.
pub fn clean_name(name: &str) -> String {
    let base: String = name
        .chars()
        .map(|c| if matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|') || c.is_control() { '_' } else { c })
        .collect();
    let base = base.trim().trim_matches('.');
    let base = if base.is_empty() { "document" } else { base };
    if base.to_ascii_lowercase().ends_with(".pdf") {
        base.to_string()
    } else {
        format!("{base}.pdf")
    }
}

/// Demande où enregistrer le PDF (modifié ou non) et l'écrit. None : l'utilisateur a annulé.
#[cfg(desktop)]
#[tauri::command]
pub async fn pdf_save(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<Option<String>, String> {
    use tauri::ipc::InvokeBody;
    use tauri::Manager;
    use tauri_plugin_dialog::DialogExt;

    let bytes = match request.body() {
        InvokeBody::Raw(bytes) if looks_like_pdf(bytes) => bytes.clone(),
        _ => return Err("PDF attendu".into()),
    };
    let name = request
        .headers()
        .get("x-name")
        .and_then(|v| v.to_str().ok())
        .map(|v| url::form_urlencoded::parse(format!("n={v}").as_bytes()).map(|(_, v)| v.into_owned()).next().unwrap_or_default())
        .unwrap_or_default();
    let mut dialog = app.dialog().file().set_file_name(clean_name(&name)).add_filter("PDF", &["pdf"]);
    if let Ok(dir) = app.path().document_dir().or_else(|_| app.path().download_dir()) {
        dialog = dialog.set_directory(dir);
    }
    let Some(path) = dialog.blocking_save_file() else { return Ok(None) };
    let mut path = path.into_path().map_err(|e| e.to_string())?;
    if path.extension().is_none() {
        path.set_extension("pdf");
    }
    std::fs::write(&path, bytes).map_err(|e| e.to_string())?;
    Ok(Some(path.to_string_lossy().into_owned()))
}

/// Choisit un PDF sur le disque ; renvoie l'adresse de sa page dans le lecteur.
#[cfg(desktop)]
#[tauri::command]
pub async fn pdf_pick(app: AppHandle) -> Option<String> {
    use tauri_plugin_dialog::DialogExt;
    let path = app.dialog().file().add_filter("PDF", &["pdf"]).blocking_pick_file()?.into_path().ok()?;
    Url::from_file_path(path).ok().map(|u| viewer_url(&u))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pdf_links_are_recognised() {
        assert!(is_pdf_url(&Url::parse("https://x.org/a/Rapport.PDF?v=2").unwrap()));
        assert!(is_pdf_url(&Url::parse("file:///home/a/b.pdf").unwrap()));
        assert!(!is_pdf_url(&Url::parse("https://x.org/a.pdf#explore-raw").unwrap()));
        assert!(!is_pdf_url(&Url::parse("https://x.org/pdf/view").unwrap()));
        assert!(!is_pdf_url(&Url::parse("ftp://x.org/a.pdf").unwrap()));
    }

    #[test]
    fn viewer_url_round_trips() {
        let src = Url::parse("https://x.org/a b.pdf?x=1&y=2").unwrap();
        let page = Url::parse(&viewer_url(&src)).unwrap();
        let (_, back) = page.query_pairs().next().unwrap();
        assert_eq!(back, src.as_str());
    }

    #[test]
    fn magic_is_checked() {
        assert!(looks_like_pdf(b"%PDF-1.7\n..."));
        assert!(looks_like_pdf(b"\xef\xbb\xbf%PDF-1.4"));
        assert!(!looks_like_pdf(b"<html>"));
    }

    #[test]
    fn names_are_safe() {
        assert_eq!(clean_name("a/b:c"), "a_b_c.pdf");
        assert_eq!(clean_name("Rapport.pdf"), "Rapport.pdf");
        assert_eq!(clean_name("  "), "document.pdf");
    }
}
