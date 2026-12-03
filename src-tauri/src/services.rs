//! Petits services réseau appelés par l'interface : météo et suggestions.

use serde::Serialize;
use serde_json::Value;
use std::time::Duration;

fn client() -> reqwest::Client {
    reqwest::Client::builder().timeout(Duration::from_secs(8)).build().unwrap_or_default()
}

#[derive(Serialize)]
pub struct Weather {
    city: String,
    temperature: f64,
    code: i64,
}

/// Météo actuelle à partir de la localisation approximative (IP), Paris à défaut.
#[tauri::command]
pub async fn weather() -> Option<Weather> {
    let http = client();
    let place: Option<Value> = async { http.get("https://ipapi.co/json/").send().await.ok()?.json().await.ok() }.await;
    let (lat, lon, city) = place
        .as_ref()
        .and_then(|p| Some((p["latitude"].as_f64()?, p["longitude"].as_f64()?, p["city"].as_str()?.to_string())))
        .unwrap_or((48.8566, 2.3522, "Paris".into()));
    let data: Value = http
        .get("https://api.open-meteo.com/v1/forecast")
        .query(&[("latitude", lat.to_string()), ("longitude", lon.to_string()), ("current_weather", "true".into())])
        .send()
        .await
        .ok()?
        .json()
        .await
        .ok()?;
    let current = &data["current_weather"];
    Some(Weather { city, temperature: current["temperature"].as_f64()?, code: current["weathercode"].as_i64()? })
}

/// Envoie une suggestion sur le Discord de l'équipe.
/// L'URL du webhook est fournie à la compilation (`EXPLORE_FEEDBACK_WEBHOOK`)
/// et n'est plus exposée dans le JavaScript de l'interface.
#[tauri::command]
pub async fn feedback_send(message: String) -> Result<(), String> {
    let Some(webhook) = option_env!("EXPLORE_FEEDBACK_WEBHOOK").filter(|w| !w.is_empty()) else {
        return Err("L'envoi de suggestions n'est pas configuré dans cette version.".into());
    };
    let message: String = message.trim().chars().take(1800).collect();
    if message.is_empty() {
        return Err("Message vide".into());
    }
    let body = serde_json::json!({ "content": format!("**Suggestion :**\n{message}"), "allowed_mentions": { "parse": [] } });
    let res = client().post(webhook).json(&body).send().await.map_err(|e| e.to_string())?;
    if res.status().is_success() { Ok(()) } else { Err(format!("Discord a répondu {}", res.status())) }
}
