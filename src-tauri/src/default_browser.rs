//! Explore comme navigateur par défaut : déclaration au système et liens reçus au lancement.

use std::path::Path;
use tauri::Url;

/// ProgID Windows des pages et liens web ouverts par Explore.
const PROG_ID: &str = "ExploreHTML";
/// Nom sous lequel Explore est déclaré comme navigateur (Windows).
const APP_KEY: &str = r"Software\Clients\StartMenuInternet\Explore";
/// Fichier .desktop qui déclare Explore comme navigateur (Linux).
const DESKTOP_FILE: &str = "explore-browser.desktop";

/// Liens à ouvrir parmi les arguments de lancement (le premier est le programme) :
/// adresses http/https, et pages .html/.htm qui existent sur le disque.
pub fn links_from_args<I: IntoIterator<Item = String>>(args: I) -> Vec<String> {
    args.into_iter()
        .skip(1)
        .filter_map(|arg| {
            if let Ok(url) = Url::parse(&arg) {
                if matches!(url.scheme(), "http" | "https") {
                    return Some(url.to_string());
                }
            }
            let path = Path::new(&arg);
            let html = path
                .extension()
                .and_then(|e| e.to_str())
                .is_some_and(|e| e.eq_ignore_ascii_case("html") || e.eq_ignore_ascii_case("htm"));
            if !html || !path.is_file() {
                return None;
            }
            let path = std::fs::canonicalize(path).ok()?;
            Url::from_file_path(path).ok().map(|u| u.to_string())
        })
        .collect()
}

/// Clés à écrire sous HKEY_CURRENT_USER : (sous-clé, nom de valeur — vide pour la valeur par défaut, donnée).
pub fn registry_entries(exe: &str) -> Vec<(String, String, String)> {
    let icon = format!("\"{exe}\",0");
    let caps = format!(r"{APP_KEY}\Capabilities");
    let entry = |key: &str, name: &str, value: &str| (key.to_string(), name.to_string(), value.to_string());
    vec![
        entry(APP_KEY, "", "Explore"),
        entry(&caps, "ApplicationName", "Explore"),
        entry(&caps, "ApplicationDescription", "Navigateur web léger"),
        entry(&caps, "ApplicationIcon", &icon),
        entry(&format!(r"{caps}\URLAssociations"), "http", PROG_ID),
        entry(&format!(r"{caps}\URLAssociations"), "https", PROG_ID),
        entry(&format!(r"{caps}\FileAssociations"), ".html", PROG_ID),
        entry(&format!(r"{caps}\FileAssociations"), ".htm", PROG_ID),
        entry(&format!(r"{APP_KEY}\DefaultIcon"), "", &icon),
        entry(&format!(r"{APP_KEY}\shell\open\command"), "", &format!("\"{exe}\"")),
        entry(r"Software\RegisteredApplications", "Explore", &caps),
        entry(&format!(r"Software\Classes\{PROG_ID}"), "", "Page web Explore"),
        entry(&format!(r"Software\Classes\{PROG_ID}\DefaultIcon"), "", &icon),
        entry(&format!(r"Software\Classes\{PROG_ID}\shell\open\command"), "", &format!("\"{exe}\" \"%1\"")),
    ]
}

/// Contenu du fichier .desktop qui déclare Explore comme navigateur.
pub fn desktop_entry(exec: &str) -> String {
    format!(
        "[Desktop Entry]\nType=Application\nName=Explore\nGenericName=Navigateur web\nExec=\"{exec}\" %u\nIcon=explore\nTerminal=false\nCategories=Network;WebBrowser;\nMimeType=text/html;x-scheme-handler/http;x-scheme-handler/https;\nStartupWMClass=explore\n"
    )
}

/// Programme à lancer pour ouvrir un lien : l'AppImage elle-même (son point de montage change à chaque lancement).
pub fn linux_exec() -> String {
    match std::env::var("APPIMAGE") {
        Ok(path) if !path.is_empty() => path,
        _ => std::env::current_exe().map(|p| p.to_string_lossy().into_owned()).unwrap_or_default(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_only_web_links_and_html_files() {
        let dir = std::env::temp_dir().join("explore-args-test");
        std::fs::create_dir_all(&dir).unwrap();
        let page = dir.join("Page Test.HTML");
        std::fs::write(&page, "<p>x</p>").unwrap();
        let args = vec![
            "explore".into(),
            "--flag".into(),
            "https://example.com/a?b=1".into(),
            "http://x.org".into(),
            "notes.txt".into(),
            "ftp://x".into(),
            page.to_string_lossy().into_owned(),
            dir.join("absent.html").to_string_lossy().into_owned(),
        ];
        let links = links_from_args(args);
        assert_eq!(links.len(), 3);
        assert_eq!(links[0], "https://example.com/a?b=1");
        assert_eq!(links[1], "http://x.org/");
        assert!(links[2].starts_with("file://") && links[2].ends_with("Page%20Test.HTML"));
    }

    #[test]
    fn binary_name_is_never_a_link() {
        assert!(links_from_args(vec!["https://example.com".to_string()]).is_empty());
    }

    #[test]
    fn registry_quotes_paths_with_spaces() {
        let exe = r"C:\Users\Jean Dupont\AppData\Local\Explore\explore.exe";
        let e = registry_entries(exe);
        let get = |k: &str, n: &str| e.iter().find(|(key, name, _)| key == k && name == n).map(|(_, _, v)| v.clone());
        assert_eq!(get(r"Software\Classes\ExploreHTML\shell\open\command", "").unwrap(), format!("\"{exe}\" \"%1\""));
        assert_eq!(get(r"Software\Clients\StartMenuInternet\Explore\Capabilities\URLAssociations", "https").unwrap(), "ExploreHTML");
        assert_eq!(get(r"Software\Clients\StartMenuInternet\Explore\Capabilities\FileAssociations", ".html").unwrap(), "ExploreHTML");
        assert_eq!(get(r"Software\RegisteredApplications", "Explore").unwrap(), r"Software\Clients\StartMenuInternet\Explore\Capabilities");
    }

    #[test]
    fn desktop_entry_handles_web_links() {
        let d = desktop_entry("/home/a b/Explore.AppImage");
        assert!(d.contains("Exec=\"/home/a b/Explore.AppImage\" %u"));
        assert!(d.contains("MimeType=text/html;x-scheme-handler/http;x-scheme-handler/https;"));
        assert!(d.contains("Name=Explore"));
    }
}
