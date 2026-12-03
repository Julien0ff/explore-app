//! Recherche Explore (DuckDuckGo) et suggestions de la barre d'adresse.

use serde_json::Value;
use std::sync::LazyLock;
use std::time::Duration;

static HTTP: LazyLock<reqwest::Client> = LazyLock::new(|| {
    reqwest::Client::builder()
        .user_agent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")
        .timeout(Duration::from_secs(10))
        .build()
        .expect("client HTTP")
});

static VQD: LazyLock<regex_lite::Regex> =
    LazyLock::new(|| regex_lite::Regex::new(r#"vqd=["']?([^"'&]+)"#).expect("regex"));

/// Page de résultats HTML (analysée côté interface).
#[tauri::command]
pub async fn search_web(query: String) -> Option<String> {
    let res = HTTP
        .post("https://html.duckduckgo.com/html/")
        .form(&[("q", query.as_str())])
        .send()
        .await
        .ok()?;
    if !res.status().is_success() {
        return None;
    }
    res.text().await.ok()
}

#[derive(serde::Deserialize, Clone, Copy)]
#[serde(rename_all = "lowercase")]
pub enum Vertical {
    Images,
    Videos,
    News,
}

#[tauri::command]
pub async fn search_vertical(query: String, kind: Vertical) -> Vec<Value> {
    vertical(&query, kind).await.unwrap_or_default()
}

async fn vertical(query: &str, kind: Vertical) -> Option<Vec<Value>> {
    let page = HTTP
        .get("https://duckduckgo.com/")
        .query(&[("q", query)])
        .send()
        .await
        .ok()?
        .text()
        .await
        .ok()?;
    let vqd = VQD.captures(&page)?.get(1)?.as_str().to_string();
    let endpoint = match kind {
        Vertical::Images => "i.js",
        Vertical::Videos => "v.js",
        Vertical::News => "news.js",
    };
    let data: Value = HTTP
        .get(format!("https://duckduckgo.com/{endpoint}"))
        .query(&[("l", "fr-fr"), ("o", "json"), ("q", query), ("vqd", &vqd), ("f", ",,,,,"), ("p", "1")])
        .header("Referer", "https://duckduckgo.com/")
        .send()
        .await
        .ok()?
        .json()
        .await
        .ok()?;
    data.get("results")?.as_array().cloned()
}

#[tauri::command]
pub async fn search_suggest(query: String) -> Vec<String> {
    if query.trim().is_empty() {
        return Vec::new();
    }
    let res = HTTP
        .get("https://suggestqueries.google.com/complete/search")
        .query(&[("client", "firefox"), ("ie", "utf-8"), ("oe", "utf-8"), ("q", query.as_str())])
        .timeout(Duration::from_secs(3))
        .send()
        .await;
    let Ok(res) = res else { return Vec::new() };
    let Ok(data) = res.json::<(String, Vec<String>)>().await else { return Vec::new() };
    data.1.into_iter().take(8).collect()
}
