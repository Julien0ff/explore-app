//! Lecture d'une valeur calculée dans une page, par l'API de chaque moteur web.
//!
//! `Webview::eval` de Tauri ne renvoie rien, et une page ne peut pas nous écrire sans
//! geste de l'utilisateur (`window.open` est bloqué par WebKit hors clic). On demande
//! donc nous-mêmes : le script est évalué dans la page et son résultat (une chaîne) revient ici.

use tauri::Webview;
use tokio::sync::oneshot;

type Reply = Result<Option<String>, String>;

async fn wait(rx: oneshot::Receiver<Reply>) -> Reply {
    tokio::time::timeout(std::time::Duration::from_secs(3), rx)
        .await
        .map_err(|_| "la page ne répond pas".to_string())?
        .map_err(|_| "évaluation interrompue".to_string())?
}

/// Évalue `script` (une expression) dans la page et renvoie sa valeur si c'est une chaîne non vide.
#[cfg(target_os = "linux")]
pub async fn eval_string(webview: &Webview, script: &str) -> Reply {
    use webkit2gtk::WebViewExt;

    let (tx, rx) = oneshot::channel();
    let script = script.to_string();
    webview
        .with_webview(move |w| {
            w.inner().evaluate_javascript(&script, None, None, None::<&gio::Cancellable>, move |result| {
                let value = result
                    .map(|v| Some(v.to_string()).filter(|s| !s.is_empty() && s != "null" && s != "undefined"))
                    .map_err(|e| e.to_string());
                let _ = tx.send(value);
            });
        })
        .map_err(|e| e.to_string())?;
    wait(rx).await
}

#[cfg(windows)]
pub async fn eval_string(webview: &Webview, script: &str) -> Reply {
    use webview2_com::ExecuteScriptCompletedHandler;
    use windows::core::HSTRING;

    let (tx, rx) = oneshot::channel::<Reply>();
    let tx = std::sync::Arc::new(parking_lot::Mutex::new(Some(tx)));
    let send = |tx: &parking_lot::Mutex<Option<oneshot::Sender<Reply>>>, r| {
        if let Some(tx) = tx.lock().take() {
            let _ = tx.send(r);
        }
    };
    let script = HSTRING::from(script);
    webview
        .with_webview(move |w| {
            let core = match unsafe { w.controller().CoreWebView2() } {
                Ok(core) => core,
                Err(e) => return send(&tx, Err(e.to_string())),
            };
            let done = tx.clone();
            // Le résultat arrive encodé en JSON (`"#aabbcc"`, `null`…).
            let handler = ExecuteScriptCompletedHandler::create(Box::new(move |result, json: String| {
                let value = result
                    .map_err(|e| e.to_string())
                    .map(|_| serde_json::from_str::<Option<String>>(&json).ok().flatten().filter(|s| !s.is_empty()));
                send(&done, value);
                Ok(())
            }));
            if let Err(e) = unsafe { core.ExecuteScript(&script, &handler) } {
                send(&tx, Err(e.to_string()));
            }
        })
        .map_err(|e| e.to_string())?;
    wait(rx).await
}

#[cfg(target_os = "macos")]
pub async fn eval_string(webview: &Webview, script: &str) -> Reply {
    use block2::RcBlock;
    use objc2::runtime::AnyObject;
    use objc2_foundation::{NSError, NSString};
    use objc2_web_kit::WKWebView;

    let (tx, rx) = oneshot::channel::<Reply>();
    let tx = std::sync::Mutex::new(Some(tx));
    let script = script.to_string();
    webview
        .with_webview(move |w| unsafe {
            let view = &*(w.inner() as *const WKWebView);
            let block = RcBlock::new(move |value: *mut AnyObject, error: *mut NSError| {
                let reply = if !error.is_null() {
                    Err((*error).localizedDescription().to_string())
                } else {
                    Ok(value
                        .as_ref()
                        .and_then(|v| v.downcast_ref::<NSString>())
                        .map(|s| s.to_string())
                        .filter(|s| !s.is_empty()))
                };
                if let Some(tx) = tx.lock().ok().and_then(|mut t| t.take()) {
                    let _ = tx.send(reply);
                }
            });
            view.evaluateJavaScript_completionHandler(&NSString::from_str(&script), Some(&block));
        })
        .map_err(|e| e.to_string())?;
    wait(rx).await
}

#[cfg(not(any(target_os = "linux", windows, target_os = "macos")))]
pub async fn eval_string(_webview: &Webview, _script: &str) -> Reply {
    Ok(None)
}
