//! Capture d'écran d'un onglet, par l'API de chaque moteur web :
//! - Windows (WebView2) : protocole DevTools `Page.captureScreenshot`, page entière comprise ;
//! - Linux (WebKitGTK) : `webkit_web_view_get_snapshot`, page entière comprise ;
//! - macOS (WKWebView) : `takeSnapshot`, zone visible seulement.
//!
//! L'image (PNG) part vers l'interface en binaire brut, qui l'affiche et peut la recadrer ;
//! l'image finale revient ici pour être copiée ou enregistrée.

use crate::tabs::Tabs;
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::{AppHandle, Manager, State, Webview};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tokio::sync::oneshot;

/// PNG brut de l'onglet (zone visible, ou page entière quand le moteur le permet).
#[tauri::command]
pub async fn tab_capture(tabs: State<'_, Tabs>, id: String, full: bool) -> Result<Response, String> {
    let webview = tabs.webview(&id).ok_or("onglet inconnu")?;
    capture(&webview, full).await.map(Response::new)
}

pub async fn capture(webview: &Webview, full: bool) -> Result<Vec<u8>, String> {
    let png = snapshot(webview, full).await?;
    if !png.starts_with(b"\x89PNG") {
        return Err("capture vide".into());
    }
    Ok(png)
}

fn png_body(request: &Request<'_>) -> Result<Vec<u8>, String> {
    match request.body() {
        InvokeBody::Raw(bytes) if bytes.starts_with(b"\x89PNG") => Ok(bytes.clone()),
        _ => Err("image PNG attendue".into()),
    }
}

/// Copie l'image dans le presse-papiers du système.
#[tauri::command]
pub fn capture_copy(app: AppHandle, request: Request<'_>) -> Result<(), String> {
    copy(&app, &png_body(&request)?)
}

pub fn copy(app: &AppHandle, png: &[u8]) -> Result<(), String> {
    let image = tauri::image::Image::from_bytes(png).map_err(|e| e.to_string())?;
    app.clipboard().write_image(&image).map_err(|e| e.to_string())
}

/// Enregistre l'image dans Images/Explore et renvoie son chemin.
#[tauri::command]
pub fn capture_save(app: AppHandle, request: Request<'_>) -> Result<String, String> {
    save(&app, &png_body(&request)?)
}

pub fn save(app: &AppHandle, png: &[u8]) -> Result<String, String> {
    let dir = app
        .path()
        .picture_dir()
        .or_else(|_| app.path().download_dir())
        .or_else(|_| app.path().home_dir())
        .map_err(|e| e.to_string())?
        .join("Explore");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or_default();
    let path = dir.join(format!("Capture Explore {stamp}.png"));
    std::fs::write(&path, png).map_err(|e| e.to_string())?;
    Ok(path.to_string_lossy().into_owned())
}

/// Montre le fichier enregistré dans le gestionnaire de fichiers.
#[tauri::command]
pub fn capture_reveal(path: String) -> Result<(), String> {
    tauri_plugin_opener::reveal_item_in_dir(path).map_err(|e| e.to_string())
}

async fn wait(rx: oneshot::Receiver<Result<Vec<u8>, String>>) -> Result<Vec<u8>, String> {
    tokio::time::timeout(std::time::Duration::from_secs(20), rx)
        .await
        .map_err(|_| "la capture a pris trop de temps".to_string())?
        .map_err(|_| "capture interrompue".to_string())?
}

#[cfg(windows)]
async fn snapshot(webview: &Webview, full: bool) -> Result<Vec<u8>, String> {
    use base64::Engine;
    use webview2_com::CallDevToolsProtocolMethodCompletedHandler;
    use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2;
    use windows::core::HSTRING;

    /// Au-delà, une capture de page entière devient trop lourde (≈ 15 écrans de haut).
    const MAX_HEIGHT: f64 = 16_000.0;
    type Done = std::sync::Arc<parking_lot::Mutex<Option<oneshot::Sender<Result<Vec<u8>, String>>>>>;
    fn finish(done: &Done, result: Result<Vec<u8>, String>) {
        if let Some(tx) = done.lock().take() {
            let _ = tx.send(result);
        }
    }
    /// Appelle une méthode DevTools ; `then` reçoit la réponse JSON.
    fn call(core: &ICoreWebView2, method: &str, params: String, done: Done, then: impl FnOnce(serde_json::Value) + 'static) {
        let failed = done.clone();
        let handler = CallDevToolsProtocolMethodCompletedHandler::create(Box::new(move |result, json: String| {
            match result.map_err(|e| e.to_string()).and_then(|_| serde_json::from_str(&json).map_err(|e| e.to_string())) {
                Ok(value) => then(value),
                Err(e) => finish(&done, Err(e)),
            }
            Ok(())
        }));
        if let Err(e) = unsafe { core.CallDevToolsProtocolMethod(&HSTRING::from(method), &HSTRING::from(params), &handler) } {
            finish(&failed, Err(e.to_string()));
        }
    }
    fn screenshot(core: &ICoreWebView2, params: serde_json::Value, done: Done) {
        let inner = done.clone();
        call(core, "Page.captureScreenshot", params.to_string(), done, move |value| {
            let png = value
                .get("data")
                .and_then(|d| d.as_str())
                .ok_or_else(|| "réponse sans image".to_string())
                .and_then(|d| base64::engine::general_purpose::STANDARD.decode(d).map_err(|e| e.to_string()));
            finish(&inner, png);
        });
    }

    let (tx, rx) = oneshot::channel();
    let done: Done = std::sync::Arc::new(parking_lot::Mutex::new(Some(tx)));
    let inner = done.clone();
    webview
        .with_webview(move |w| {
            let core = match unsafe { w.controller().CoreWebView2() } {
                Ok(core) => core,
                Err(e) => return finish(&inner, Err(e.to_string())),
            };
            if !full {
                return screenshot(&core, serde_json::json!({ "format": "png" }), inner);
            }
            // Page entière : taille du document, puis capture au-delà de la zone visible.
            let next = core.clone();
            let then_done = inner.clone();
            call(&core, "Page.getLayoutMetrics", "{}".into(), inner, move |metrics| {
                let size = &metrics["cssContentSize"];
                let width = size["width"].as_f64().unwrap_or(1280.0);
                let height = size["height"].as_f64().unwrap_or(800.0).min(MAX_HEIGHT);
                screenshot(
                    &next,
                    serde_json::json!({
                        "format": "png",
                        "captureBeyondViewport": true,
                        "clip": { "x": 0, "y": 0, "width": width, "height": height, "scale": 1 },
                    }),
                    then_done,
                );
            });
        })
        .map_err(|e| e.to_string())?;
    wait(rx).await
}

#[cfg(target_os = "linux")]
async fn snapshot(webview: &Webview, full: bool) -> Result<Vec<u8>, String> {
    use webkit2gtk::{SnapshotOptions, SnapshotRegion, WebViewExt};

    let (tx, rx) = oneshot::channel();
    webview
        .with_webview(move |w| {
            let region = if full { SnapshotRegion::FullDocument } else { SnapshotRegion::Visible };
            w.inner().snapshot(region, SnapshotOptions::NONE, None::<&gio::Cancellable>, move |result| {
                let png = result.map_err(|e| e.to_string()).and_then(|surface| {
                    let image = cairo::ImageSurface::try_from(surface).map_err(|_| "image illisible".to_string())?;
                    let mut out = Vec::new();
                    image.write_to_png(&mut out).map_err(|e| e.to_string())?;
                    Ok(out)
                });
                let _ = tx.send(png);
            });
        })
        .map_err(|e| e.to_string())?;
    wait(rx).await
}

#[cfg(target_os = "macos")]
async fn snapshot(webview: &Webview, _full: bool) -> Result<Vec<u8>, String> {
    use block2::RcBlock;
    use objc2_app_kit::{NSBitmapImageFileType, NSBitmapImageRep, NSImage};
    use objc2_foundation::{MainThreadMarker, NSDictionary, NSError};
    use objc2_web_kit::{WKSnapshotConfiguration, WKWebView};

    let (tx, rx) = oneshot::channel();
    let tx = std::sync::Mutex::new(Some(tx));
    webview
        .with_webview(move |w| unsafe {
            let view = &*(w.inner() as *const WKWebView);
            let mtm = MainThreadMarker::new_unchecked();
            let config = WKSnapshotConfiguration::new(mtm);
            let block = RcBlock::new(move |image: *mut NSImage, _error: *mut NSError| {
                let png = image
                    .as_ref()
                    .and_then(|image| image.TIFFRepresentation())
                    .and_then(|tiff| NSBitmapImageRep::imageRepWithData(&tiff))
                    .and_then(|rep| rep.representationUsingType_properties(NSBitmapImageFileType::PNG, &NSDictionary::new()))
                    .map(|data| data.to_vec())
                    .ok_or_else(|| "capture impossible".to_string());
                if let Some(tx) = tx.lock().ok().and_then(|mut t| t.take()) {
                    let _ = tx.send(png);
                }
            });
            view.takeSnapshotWithConfiguration_completionHandler(Some(&config), &block);
        })
        .map_err(|e| e.to_string())?;
    wait(rx).await
}
