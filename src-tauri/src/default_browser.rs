//! Explore comme navigateur par défaut : déclaration au système et liens reçus au lancement.

use tauri::Url;

/// ProgID Windows des pages et liens web ouverts par Explore.
#[cfg_attr(not(windows), allow(dead_code))]
const PROG_ID: &str = "ExploreHTML";
/// Nom sous lequel Explore est déclaré comme navigateur (Windows).
#[cfg_attr(not(windows), allow(dead_code))]
const APP_KEY: &str = r"Software\Clients\StartMenuInternet\Explore";
/// Fichier .desktop qui déclare Explore comme navigateur (Linux).
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
const DESKTOP_FILE: &str = "explore-browser.desktop";

/// Liens à ouvrir parmi les arguments de lancement (le premier est le programme) :
/// adresses http/https, et pages .html/.htm qui existent sur le disque.
pub fn links_from_args<I: IntoIterator<Item = String>>(args: I) -> Vec<String> {
    args.into_iter()
        .skip(1)
        .filter_map(|arg| {
            // Une URL file:// (Linux, %u) est ramenée à son chemin, puis traitée comme lui.
            let path = match Url::parse(&arg) {
                Ok(url) if matches!(url.scheme(), "http" | "https") => return Some(url.to_string()),
                Ok(url) if url.scheme() == "file" => url.to_file_path().ok()?,
                _ => std::path::PathBuf::from(&arg),
            };
            let path = path.as_path();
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

/// Liens reçus du système (lancement, autre instance, macOS) : gardés tant que l'interface
/// n'écoute pas encore, puis transmis directement.
#[derive(Default)]
pub struct LinkInbox {
    pending: parking_lot::Mutex<Vec<String>>,
    ready: std::sync::atomic::AtomicBool,
}

impl LinkInbox {
    /// Renvoie le lien à émettre tout de suite si l'interface écoute ; sinon il attend `take`.
    pub fn receive(&self, url: String) -> Option<String> {
        let mut pending = self.pending.lock();
        if self.ready.load(std::sync::atomic::Ordering::SeqCst) {
            return Some(url);
        }
        pending.push(url);
        None
    }

    /// Appelé par l'interface quand elle écoute : rend les liens en attente.
    pub fn take(&self) -> Vec<String> {
        let mut pending = self.pending.lock();
        self.ready.store(true, std::sync::atomic::Ordering::SeqCst);
        std::mem::take(&mut *pending)
    }
}

/// Clés à écrire sous HKEY_CURRENT_USER : (sous-clé, nom de valeur — vide pour la valeur par défaut, donnée).
#[cfg_attr(not(windows), allow(dead_code))]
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
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
pub fn desktop_entry(exec: &str) -> String {
    format!(
        "[Desktop Entry]\nType=Application\nName=Explore\nGenericName=Navigateur web\nExec=\"{exec}\" %u\nIcon=explore\nTerminal=false\nCategories=Network;WebBrowser;\nMimeType=text/html;x-scheme-handler/http;x-scheme-handler/https;\nStartupWMClass=explore\nNoDisplay=true\n"
    )
}

/// Programme à lancer pour ouvrir un lien : l'AppImage elle-même (son point de montage change à chaque lancement).
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
pub fn linux_exec() -> String {
    match std::env::var("APPIMAGE") {
        Ok(path) if !path.is_empty() => path,
        _ => std::env::current_exe().map(|p| p.to_string_lossy().into_owned()).unwrap_or_default(),
    }
}

/// Explore est-il déclaré, et choisi, comme navigateur par défaut ?
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    pub supported: bool,
    pub is_default: bool,
}

#[tauri::command]
pub fn default_browser_status() -> Status {
    Status { supported: cfg!(any(windows, target_os = "linux", target_os = "macos")), is_default: platform::is_default() }
}

/// Déclare Explore comme navigateur, puis demande au système d'en faire le navigateur par défaut
/// (Windows : la page « Applications par défaut » s'ouvre ; macOS : le système demande confirmation).
#[tauri::command]
pub fn default_browser_set() -> Result<(), String> {
    platform::set()
}

/// Réécrit la déclaration si elle existe déjà : le chemin du programme a pu changer (mise à jour, AppImage déplacée).
pub fn refresh() {
    platform::refresh();
}

#[cfg(windows)]
mod platform {
    use super::{registry_entries, APP_KEY, PROG_ID};
    use winreg::enums::HKEY_CURRENT_USER;
    use winreg::RegKey;

    fn register() -> Result<(), String> {
        let exe = std::env::current_exe().map_err(|e| e.to_string())?;
        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        for (key, name, value) in registry_entries(&exe.to_string_lossy()) {
            let (k, _) = hkcu.create_subkey(&key).map_err(|e| e.to_string())?;
            k.set_value(&name, &value).map_err(|e| e.to_string())?;
        }
        Ok(())
    }

    pub fn set() -> Result<(), String> {
        register()?;
        // Windows ne laisse pas une application se choisir elle-même : on ouvre la page des réglages.
        tauri_plugin_opener::open_url("ms-settings:defaultapps?registeredAppUser=Explore", None::<&str>).map_err(|e| e.to_string())
    }

    pub fn is_default() -> bool {
        RegKey::predef(HKEY_CURRENT_USER)
            .open_subkey(r"Software\Microsoft\Windows\Shell\Associations\UrlAssociations\https\UserChoice")
            .and_then(|k| k.get_value::<String, _>("ProgId"))
            .is_ok_and(|id| id == PROG_ID)
    }

    pub fn refresh() {
        if RegKey::predef(HKEY_CURRENT_USER).open_subkey(APP_KEY).is_ok() {
            let _ = register();
        }
    }
}

#[cfg(target_os = "linux")]
mod platform {
    use super::{desktop_entry, linux_exec, DESKTOP_FILE};
    use std::path::PathBuf;
    use std::process::Command;

    fn applications_dir() -> Option<PathBuf> {
        let data = std::env::var_os("XDG_DATA_HOME")
            .filter(|d| !d.is_empty())
            .map(PathBuf::from)
            .or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".local/share")))?;
        Some(data.join("applications"))
    }

    fn register() -> Result<(), String> {
        let dir = applications_dir().ok_or("dossier personnel introuvable")?;
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        std::fs::write(dir.join(DESKTOP_FILE), desktop_entry(&linux_exec())).map_err(|e| e.to_string())?;
        let _ = Command::new("update-desktop-database").arg(&dir).status();
        Ok(())
    }

    pub fn set() -> Result<(), String> {
        register()?;
        let ok = Command::new("xdg-settings")
            .args(["set", "default-web-browser", DESKTOP_FILE])
            .status()
            .is_ok_and(|s| s.success());
        if ok {
            Ok(())
        } else {
            Err("Impossible de changer le navigateur par défaut (xdg-settings a échoué). Choisissez Explore dans les réglages de votre bureau.".into())
        }
    }

    pub fn is_default() -> bool {
        Command::new("xdg-settings")
            .args(["get", "default-web-browser"])
            .output()
            .is_ok_and(|o| String::from_utf8_lossy(&o.stdout).trim() == DESKTOP_FILE)
    }

    pub fn refresh() {
        if applications_dir().is_some_and(|d| d.join(DESKTOP_FILE).exists()) {
            let _ = register();
        }
    }
}

#[cfg(target_os = "macos")]
mod platform {
    use objc2_app_kit::NSWorkspace;
    use objc2_foundation::{NSBundle, NSString, NSURL};

    pub fn set() -> Result<(), String> {
        let workspace = NSWorkspace::sharedWorkspace();
        let app = NSBundle::mainBundle().bundleURL();
        for scheme in ["http", "https"] {
            // Le système demande lui-même confirmation à l'utilisateur.
            workspace.setDefaultApplicationAtURL_toOpenURLsWithScheme_completionHandler(&app, &NSString::from_str(scheme), None);
        }
        Ok(())
    }

    pub fn is_default() -> bool {
        let Some(probe) = NSURL::URLWithString(&NSString::from_str("https://example.com")) else {
            return false;
        };
        let Some(handler) = NSWorkspace::sharedWorkspace().URLForApplicationToOpenURL(&probe) else {
            return false;
        };
        let mine = NSBundle::mainBundle().bundleIdentifier();
        let theirs = NSBundle::bundleWithURL(&handler).and_then(|b| b.bundleIdentifier());
        matches!((mine, theirs), (Some(a), Some(b)) if a.to_string() == b.to_string())
    }

    pub fn refresh() {}
}

#[cfg(not(any(windows, target_os = "linux", target_os = "macos")))]
mod platform {
    pub fn set() -> Result<(), String> {
        Err("non pris en charge".into())
    }
    pub fn is_default() -> bool {
        false
    }
    pub fn refresh() {}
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
    fn accepts_file_urls_of_existing_html_pages() {
        // Linux (%u) : le gestionnaire de fichiers passe une URL file:// plutôt qu'un chemin.
        let dir = std::env::temp_dir().join("explore-args-file-url");
        std::fs::create_dir_all(&dir).unwrap();
        let page = dir.join("index.html");
        std::fs::write(&page, "<p>x</p>").unwrap();
        let url = Url::from_file_path(std::fs::canonicalize(&page).unwrap()).unwrap().to_string();
        let missing = Url::from_file_path(dir.join("absent.html")).unwrap().to_string();
        let text = Url::from_file_path(dir.join("notes.txt")).unwrap().to_string();
        let links = links_from_args(vec!["explore".into(), url.clone(), missing, text]);
        assert_eq!(links, vec![url]);
    }

    #[test]
    fn links_wait_until_the_interface_listens() {
        let inbox = LinkInbox::default();
        assert_eq!(inbox.receive("https://a.fr/".into()), None);
        assert_eq!(inbox.receive("https://b.fr/".into()), None);
        assert_eq!(inbox.take(), vec!["https://a.fr/", "https://b.fr/"]);
        // Une fois l'interface prête, les liens lui sont envoyés directement.
        assert_eq!(inbox.receive("https://c.fr/".into()), Some("https://c.fr/".to_string()));
        assert!(inbox.take().is_empty());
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
        // Déclaration seulement : pas de second « Explore » dans le menu des applications.
        assert!(d.contains("NoDisplay=true"));
    }
}
