// Bureau : chaque onglet est une webview enfant, derrière le proxy local (bouclier, VPN).
#[cfg(desktop)]
mod capture;
#[cfg(desktop)]
mod default_browser;
#[cfg(desktop)]
mod presence;
#[cfg(desktop)]
mod proxy;
#[cfg(desktop)]
mod script;
#[cfg(desktop)]
mod smoke;
#[cfg(desktop)]
mod tabs;
#[cfg(desktop)]
mod vault;
#[cfg(desktop)]
mod vpn;
// Communs au bureau et au mobile.
mod inbox;
mod pdf;
#[cfg_attr(desktop, allow(dead_code))]
mod release;
mod shield;
mod search;
mod services;

#[cfg(desktop)]
use std::sync::atomic::AtomicBool;
use std::sync::Arc;
#[cfg(desktop)]
use tauri::{LogicalPosition, Url, WebviewBuilder};
use tauri::{Emitter, Manager, WebviewUrl};
#[cfg(desktop)]
use tauri_plugin_deep_link::DeepLinkExt;
#[cfg(desktop)]
use tauri_plugin_dialog::DialogExt;

#[cfg(desktop)]
/// Ouvre un sélecteur de fichier et renvoie le contenu d'un export de favoris (HTML).
#[tauri::command]
async fn import_bookmarks_file(app: tauri::AppHandle) -> Option<String> {
    let path = app
        .dialog()
        .file()
        .add_filter("Favoris HTML", &["html", "htm"])
        .blocking_pick_file()?
        .into_path()
        .ok()?;
    std::fs::read_to_string(path).ok()
}

static LINKS: std::sync::LazyLock<inbox::LinkInbox> = std::sync::LazyLock::new(Default::default);

/// Liens explore:// reçus avant que l'interface écoute (lancement par un lien).
#[tauri::command]
fn take_deep_links() -> Vec<String> {
    LINKS.take()
}

/// Fond bleu nuit de la fenêtre, le même que l'écran de lancement : pas d'éclair blanc à l'ouverture.
const NIGHT: tauri::window::Color = tauri::window::Color(13, 20, 38, 255);

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(desktop)]
    run_desktop();
    #[cfg(mobile)]
    run_mobile();
}

/// Mobile : une seule fenêtre pour l'interface ; les pages des sites sont des vues natives
/// gérées par le plugin explore-tabs, sous l'interface.
#[cfg(mobile)]
fn run_mobile() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_explore_tabs::init())
        .setup(|app| {
            // Bouclier : la liste est confiée au plugin explore-tabs par l'interface (shield_domains),
            // et de nouveau quand la liste distante arrive (évènement shield:list).
            let data_dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&data_dir)?;
            let shield = Arc::new(shield::Shield::load(data_dir));
            tauri::async_runtime::spawn({
                let shield = shield.clone();
                let app = app.handle().clone();
                async move {
                    if shield.refresh().await {
                        let _ = app.emit("shield:list", ());
                    }
                }
            });
            app.manage(shield);

            tauri::WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .background_color(NIGHT)
                .build()?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            shield::shield_info,
            shield::shield_domains,
            shield::shield_set_enabled,
            shield::shield_block_domain,
            shield::shield_unblock_domain,
            search::search_web,
            search::search_vertical,
            search::search_suggest,
            search::search_answer,
            services::weather,
            services::feedback_send,
            release::latest_release,
            pdf::pdf_fetch,
            take_deep_links,
        ])
        .build(tauri::generate_context!())
        .expect("erreur au lancement d'Explore")
        .run(|_app, _event| {
            // iPhone : liens explore:// (retour de connexion, explore://open?url=…). Sur Android,
            // le plugin les reçoit lui-même (intents), il ne faut pas les ouvrir deux fois.
            #[cfg(target_os = "ios")]
            if let tauri::RunEvent::Opened { urls } = _event {
                for url in urls {
                    if let Some(url) = LINKS.receive(url.to_string()) {
                        let _ = _app.emit("deep-link", url);
                    }
                }
            }
        });
}

#[cfg(desktop)]
fn run_desktop() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            if let Some(window) = app.get_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
            // Lien ouvert depuis une autre application (Explore navigateur par défaut).
            for url in default_browser::links_from_args(argv) {
                if let Some(url) = LINKS.receive(url) {
                    let _ = app.emit("deep-link", url);
                }
            }
        }))
        .plugin(tauri_plugin_deep_link::init())
        // Sans son script de page : injecté dans chaque onglet, il annulait les clics sur les liens
        // target=_blank (et les Ctrl+clic) pour les ouvrir hors d'Explore, ce que les onglets n'ont pas le droit de faire.
        .plugin(tauri_plugin_opener::Builder::new().open_js_links_on_click(false).build())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&data_dir)?;

            // Bouclier + proxy local, démarrés avant toute webview.
            let shield = Arc::new(shield::Shield::load(data_dir));
            let proxy_addr = proxy::start(shield.clone())?;
            let proxy_url = Url::parse(&format!("http://{proxy_addr}"))?;
            tauri::async_runtime::spawn({
                let shield = shield.clone();
                async move { shield.refresh().await }
            });
            shield::spawn_stats(app.handle().clone(), shield.clone());
            app.manage(shield);
            app.manage(tabs::Tabs::new(proxy_url.clone()));

            let presence = Arc::new(AtomicBool::new(false));
            presence::spawn(presence.clone());
            app.manage(presence::Presence(presence));

            // Fenêtre sans décorations : la barre de titre est dessinée par l'interface.
            let window = tauri::window::WindowBuilder::new(app, "main")
                .title("Explore")
                .inner_size(1280.0, 820.0)
                .min_inner_size(760.0, 480.0)
                .decorations(false)
                .background_color(NIGHT)
                .build()?;
            let ui = WebviewBuilder::new("ui", WebviewUrl::App("index.html".into()))
                .proxy_url(proxy_url)
                .background_color(NIGHT)
                .auto_resize();
            window.add_child(ui, LogicalPosition::new(0.0, 0.0), window.inner_size()?)?;

            // Liens explore:// (au lancement ou depuis une autre instance).
            #[cfg(any(windows, target_os = "linux"))]
            let _ = app.deep_link().register_all();
            // Lancé par un lien (connexion revenue du navigateur…) : l'interface le récupère à son démarrage.
            if let Ok(Some(urls)) = app.deep_link().get_current() {
                for url in urls {
                    LINKS.receive(url.to_string());
                }
            }
            // Lancé pour ouvrir un lien ou une page .html (Explore navigateur par défaut).
            // args_os : un nom de fichier non UTF-8 (Linux) ne doit pas faire planter le lancement.
            let args = std::env::args_os().filter_map(|a| a.into_string().ok());
            for url in default_browser::links_from_args(args) {
                LINKS.receive(url);
            }
            default_browser::refresh();
            let handle = app.handle().clone();
            app.deep_link().on_open_url(move |event| {
                // macOS : les liens arrivent ici, même au lancement (avant que l'interface écoute).
                if let Some(window) = handle.get_window("main") {
                    let _ = window.unminimize();
                    let _ = window.set_focus();
                }
                for url in event.urls() {
                    if let Some(url) = LINKS.receive(url.to_string()) {
                        let _ = handle.emit("deep-link", url);
                    }
                }
            });
            smoke::spawn(app.handle());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            default_browser::default_browser_status,
            default_browser::default_browser_set,
            tabs::tab_open,
            tabs::tab_navigate,
            tabs::tab_close,
            tabs::tab_url,
            tabs::tab_fill,
            tabs::tab_ambient,
            tabs::tab_playing,
            tabs::tabs_layout,
            tabs::tab_action,
            capture::tab_capture,
            capture::capture_copy,
            capture::capture_save,
            capture::capture_reveal,
            pdf::pdf_fetch,
            pdf::pdf_save,
            pdf::pdf_pick,
            pdf::pdf_viewer_set,
            tabs::clear_browsing_data,
            shield::shield_info,
            shield::shield_domains,
            shield::shield_set_enabled,
            shield::shield_set_exceptions,
            shield::shield_set_page,
            shield::shield_page_blocked,
            shield::shield_block_domain,
            shield::shield_unblock_domain,
            shield::vpn_set,
            shield::vpn_ping,
            search::search_web,
            search::search_vertical,
            search::search_suggest,
            search::search_answer,
            services::weather,
            services::feedback_send,
            vault::vault_load,
            vault::vault_save,
            take_deep_links,
            presence::presence_set,
            import_bookmarks_file,
        ])
        .run(tauri::generate_context!())
        .expect("erreur au lancement d'Explore");
}
