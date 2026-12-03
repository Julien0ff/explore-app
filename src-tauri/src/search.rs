//! Recherche Explore (DuckDuckGo, Bing pour les images) et suggestions de la barre d'adresse.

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

/// Vignette d'image de Bing : sa taille affichée et ses données (JSON échappé en HTML).
static BING_TILE: LazyLock<regex_lite::Regex> = LazyLock::new(|| {
    regex_lite::Regex::new(r#"class="iusc"[^>]*?height:(\d+)px;width:(\d+)px[^>]*?\bm="([^"]+)""#).expect("regex")
});

static VQD: LazyLock<regex_lite::Regex> =
    LazyLock::new(|| regex_lite::Regex::new(r#"vqd=["']?([^"'&]+)"#).expect("regex"));

/// Page de résultats HTML (analysée côté interface).
#[tauri::command]
pub async fn search_web(query: String, region: Option<String>) -> Option<String> {
    let region = region.unwrap_or_else(|| "fr-fr".into());
    let res = HTTP
        .post("https://html.duckduckgo.com/html/")
        .form(&[("q", query.as_str()), ("kl", region.as_str())])
        .send()
        .await
        .ok()?;
    if !res.status().is_success() {
        return None;
    }
    let html = res.text().await.ok()?;
    // Page de vérification anti-robot : ce n'est pas « aucun résultat ».
    if is_challenge(&html) {
        return None;
    }
    Some(html)
}

fn is_challenge(html: &str) -> bool {
    html.contains("anomaly-modal") || html.contains("challenge-form")
}

/// Images : DuckDuckGo exige désormais une vérification anti-robot pour i.js, on passe par Bing.
/// Bing renvoie de temps en temps une page presque vide : on réessaie alors, deux fois au plus.
async fn images(query: &str) -> Option<Vec<Value>> {
    let mut best = Vec::new();
    for _ in 0..3 {
        let Ok(res) = HTTP
            .get("https://www.bing.com/images/async")
            .query(&[("q", query), ("first", "1"), ("count", "50"), ("mmasync", "1")])
            .send()
            .await
        else {
            continue;
        };
        let found = parse_bing_images(&res.text().await.unwrap_or_default());
        if found.len() > best.len() {
            best = found;
        }
        if best.len() >= 10 {
            break;
        }
    }
    Some(best)
}

fn unescape_html(s: &str) -> String {
    s.replace("&quot;", "\"").replace("&#39;", "'").replace("&lt;", "<").replace("&gt;", ">").replace("&amp;", "&")
}

fn parse_bing_images(html: &str) -> Vec<Value> {
    BING_TILE
        .captures_iter(html)
        .filter_map(|c| {
            let m: Value = serde_json::from_str(&unescape_html(&c[3])).ok()?;
            let image = m.get("murl")?.as_str()?;
            let page = m.get("purl")?.as_str()?;
            Some(serde_json::json!({
                "image": image,
                "thumbnail": m.get("turl").and_then(Value::as_str).unwrap_or(image),
                "title": m.get("t").and_then(Value::as_str).unwrap_or_default(),
                "url": page,
                "width": c[2].parse::<u32>().ok(),
                "height": c[1].parse::<u32>().ok(),
            }))
        })
        .collect()
}

#[derive(serde::Deserialize, Clone, Copy)]
#[serde(rename_all = "lowercase")]
pub enum Vertical {
    Images,
    Videos,
    News,
}

#[tauri::command]
pub async fn search_vertical(query: String, kind: Vertical, region: Option<String>) -> Vec<Value> {
    vertical(&query, kind, region.as_deref().unwrap_or("fr-fr"))
        .await
        .unwrap_or_default()
}

async fn vertical(query: &str, kind: Vertical, region: &str) -> Option<Vec<Value>> {
    if let Vertical::Images = kind {
        return images(query).await;
    }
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
        .query(&[
            ("l", region),
            ("o", "json"),
            ("q", query),
            ("vqd", &vqd),
            ("f", ",,,,,"),
            ("p", "1"),
        ])
        .header("Referer", "https://duckduckgo.com/")
        .send()
        .await
        .ok()?
        .json()
        .await
        .ok()?;
    data.get("results")?.as_array().cloned()
}

/// Réponse instantanée (encadré à côté des résultats) : résumé Wikipédia ou définition.
#[derive(serde::Serialize, Debug, PartialEq)]
pub struct Answer {
    heading: String,
    text: String,
    source: String,
    url: String,
    image: Option<String>,
}

#[tauri::command]
pub async fn search_answer(query: String, lang: Option<String>) -> Option<Answer> {
    let lang = if lang.as_deref() == Some("en") {
        "en-us"
    } else {
        "fr-fr"
    };
    let data: Value = HTTP
        .get("https://api.duckduckgo.com/")
        .query(&[
            ("q", query.as_str()),
            ("format", "json"),
            ("no_html", "1"),
            ("skip_disambig", "1"),
            ("kl", lang),
        ])
        .timeout(Duration::from_secs(4))
        .send()
        .await
        .ok()?
        .json()
        .await
        .ok()?;
    parse_answer(&data)
}

fn parse_answer(data: &Value) -> Option<Answer> {
    let text = data["AbstractText"].as_str().filter(|t| !t.is_empty())?;
    let image = data["Image"].as_str().filter(|i| !i.is_empty()).map(|i| {
        if i.starts_with('/') {
            format!("https://duckduckgo.com{i}")
        } else {
            i.to_string()
        }
    });
    Some(Answer {
        heading: data["Heading"].as_str().unwrap_or_default().to_string(),
        text: text.to_string(),
        source: data["AbstractSource"]
            .as_str()
            .unwrap_or_default()
            .to_string(),
        url: data["AbstractURL"].as_str().unwrap_or_default().to_string(),
        image,
    })
}

#[tauri::command]
pub async fn search_suggest(query: String) -> Vec<String> {
    if query.trim().is_empty() {
        return Vec::new();
    }
    let res = HTTP
        .get("https://suggestqueries.google.com/complete/search")
        .query(&[
            ("client", "firefox"),
            ("ie", "utf-8"),
            ("oe", "utf-8"),
            ("q", query.as_str()),
        ])
        .timeout(Duration::from_secs(3))
        .send()
        .await;
    let Ok(res) = res else { return Vec::new() };
    let Ok(data) = res.json::<(String, Vec<String>)>().await else {
        return Vec::new();
    };
    data.1.into_iter().take(8).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn challenge_page_is_detected() {
        assert!(is_challenge(r#"<div class="anomaly-modal__title">"#));
        assert!(!is_challenge(r#"<div class="result results_links">"#));
    }

    #[test]
    fn answer_needs_text_and_fixes_image_path() {
        let empty = serde_json::json!({ "AbstractText": "", "Heading": "Rien" });
        assert_eq!(parse_answer(&empty), None);
        let full = serde_json::json!({
            "AbstractText": "Instrument de navigation.",
            "Heading": "Boussole",
            "AbstractSource": "Wikipédia",
            "AbstractURL": "https://fr.wikipedia.org/wiki/Boussole",
            "Image": "/i/abc.png"
        });
        let a = parse_answer(&full).unwrap();
        assert_eq!(a.image.as_deref(), Some("https://duckduckgo.com/i/abc.png"));
        assert_eq!(a.heading, "Boussole");
    }

    #[test]
    fn reads_bing_image_tiles() {
        let html = r##"<a class="iusc" style="height:180px;width:132px" m="{&quot;purl&quot;:&quot;https://ex.com/p&quot;,&quot;murl&quot;:&quot;https://ex.com/a.jpg&quot;,&quot;turl&quot;:&quot;https://tse.mm.bing.net/th?id=1&amp;pid=15&quot;,&quot;t&quot;:&quot;Un chat&quot;}" href="x">"##;
        let r = parse_bing_images(html);
        assert_eq!(r.len(), 1);
        assert_eq!(r[0]["image"], "https://ex.com/a.jpg");
        assert_eq!(r[0]["thumbnail"], "https://tse.mm.bing.net/th?id=1&pid=15");
        assert_eq!(r[0]["width"], 132);
        assert_eq!(r[0]["title"], "Un chat");
    }
}
