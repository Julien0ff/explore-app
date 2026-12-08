//! Recherche Explore (méta-moteur : plusieurs index fusionnés et classés par Explore) et suggestions.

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

/// Un résultat web, tel qu'Explore l'affiche.
#[derive(serde::Serialize, serde::Deserialize, Clone, Debug, PartialEq)]
pub struct WebResult {
    pub title: String,
    pub url: String,
    pub snippet: String,
}

/// Serveur de recherche d'Explore (index de Brave Search, clé gardée côté serveur).
const EXPLORE_SEARCH: &str = "https://explore.thefoxy.me/api/search";

/// Recherche web d'Explore : le serveur d'Explore d'abord ; s'il ne répond pas (quota, panne), plusieurs
/// index interrogés en même temps, résultats fusionnés et classés par Explore. Échec si rien ne répond.
#[tauri::command]
pub async fn search_web(query: String, region: Option<String>) -> Option<Vec<WebResult>> {
    let region = region.unwrap_or_else(|| "fr-fr".into());
    if let Some(found) = explore_web(&query, &region).await {
        return Some(found);
    }
    let (bing, ddg, wiki) = tokio::join!(bing_web(&query, &region), ddg_web(&query, &region), wikipedia_web(&query, &region));
    let bing = bing.and_then(|l| trusted(l, &query));
    let ddg = ddg.and_then(|l| trusted(l, &query));
    if bing.is_none() && ddg.is_none() {
        return None;
    }
    let lists = [(1.0, bing.unwrap_or_default()), (1.0, ddg.unwrap_or_default()), (0.5, wiki.unwrap_or_default())];
    Some(merge(&lists))
}

/// Mots d'au moins 3 lettres, en minuscules et sans accents.
fn words(text: &str) -> Vec<String> {
    let folded: String = text
        .to_lowercase()
        .chars()
        .map(|c| match c {
            'à' | 'â' | 'ä' | 'á' => 'a',
            'é' | 'è' | 'ê' | 'ë' => 'e',
            'î' | 'ï' | 'í' => 'i',
            'ô' | 'ö' | 'ó' => 'o',
            'ù' | 'û' | 'ü' | 'ú' => 'u',
            'ç' => 'c',
            c if c.is_alphanumeric() => c,
            _ => ' ',
        })
        .collect();
    folded.split_whitespace().filter(|w| w.chars().count() >= 3).map(str::to_string).collect()
}

/// Une source qui répond à côté (la plupart de ses résultats sans aucun mot de la recherche) est
/// écartée : certains index renvoient des pages au hasard quand ils se méfient d'un client.
fn trusted(list: Vec<WebResult>, query: &str) -> Option<Vec<WebResult>> {
    let terms = words(query);
    if terms.is_empty() || list.is_empty() {
        return Some(list);
    }
    let on_topic = list
        .iter()
        .filter(|w| {
            let text = words(&format!("{} {} {}", w.title, w.snippet, w.url)).join(" ");
            terms.iter().any(|t| text.contains(t.as_str()))
        })
        .count();
    (on_topic * 2 >= list.len()).then_some(list)
}

async fn explore_web(query: &str, region: &str) -> Option<Vec<WebResult>> {
    let (lang, _) = locale(region);
    let res = HTTP
        .get(EXPLORE_SEARCH)
        .query(&[("q", query), ("lang", lang)])
        .timeout(Duration::from_secs(6))
        .send()
        .await
        .ok()?;
    if !res.status().is_success() {
        return None;
    }
    res.json().await.ok()
}

/// « fr-fr » → (« fr », « FR ») ; « us-en » → (« en », « US »).
fn locale(region: &str) -> (&'static str, &'static str) {
    if region.starts_with("fr") {
        ("fr", "FR")
    } else {
        ("en", "US")
    }
}

/// Rang de chaque source pondéré (fusion par rangs réciproques), doublons réunis par adresse.
fn merge(lists: &[(f64, Vec<WebResult>)]) -> Vec<WebResult> {
    const K: f64 = 10.0;
    let mut order: Vec<(String, f64, WebResult)> = Vec::new();
    for (weight, list) in lists {
        for (rank, item) in list.iter().enumerate() {
            let key = url_key(&item.url);
            let score = weight / (K + rank as f64 + 1.0);
            match order.iter_mut().find(|(k, _, _)| *k == key) {
                Some((_, total, kept)) => {
                    *total += score;
                    if item.snippet.len() > kept.snippet.len() {
                        kept.snippet = item.snippet.clone();
                    }
                }
                None => order.push((key, score, item.clone())),
            }
        }
    }
    // Tri stable : à score égal, l'ordre d'arrivée reste.
    order.sort_by(|a, b| b.1.total_cmp(&a.1));
    order.into_iter().map(|(_, _, item)| item).collect()
}

/// Même page malgré http/https, « www. » ou une barre finale.
fn url_key(raw: &str) -> String {
    match url::Url::parse(raw) {
        Ok(u) => {
            let host = u.host_str().unwrap_or_default().trim_start_matches("www.").to_lowercase();
            let path = u.path().trim_end_matches('/');
            match u.query() {
                Some(q) => format!("{host}{path}?{q}"),
                None => format!("{host}{path}"),
            }
        }
        Err(_) => raw.to_string(),
    }
}

static TAG: LazyLock<regex_lite::Regex> = LazyLock::new(|| regex_lite::Regex::new(r"<[^>]*>").expect("regex"));
static ENTITY: LazyLock<regex_lite::Regex> =
    LazyLock::new(|| regex_lite::Regex::new(r"&(#[0-9]+|#[xX][0-9a-fA-F]+|[a-zA-Z]+);").expect("regex"));

/// Texte d'un fragment HTML : sans balises, entités décodées, espaces resserrés.
fn clean_html(html: &str) -> String {
    let text = TAG.replace_all(html, "");
    let text = ENTITY.replace_all(&text, |c: &regex_lite::Captures| {
        let e = &c[1];
        let code = if let Some(hex) = e.strip_prefix("#x").or_else(|| e.strip_prefix("#X")) {
            u32::from_str_radix(hex, 16).ok()
        } else if let Some(dec) = e.strip_prefix('#') {
            dec.parse().ok()
        } else {
            None
        };
        if let Some(ch) = code.and_then(char::from_u32) {
            return ch.to_string();
        }
        match e {
            "amp" => "&",
            "lt" => "<",
            "gt" => ">",
            "quot" => "\"",
            "apos" => "'",
            "nbsp" => " ",
            "hellip" => "…",
            "middot" => "·",
            "laquo" => "«",
            "raquo" => "»",
            _ => return c[0].to_string(),
        }
        .to_string()
    });
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}

async fn bing_web(query: &str, region: &str) -> Option<Vec<WebResult>> {
    let (lang, cc) = locale(region);
    let res = HTTP
        .get("https://www.bing.com/search")
        .query(&[("q", query), ("setlang", lang), ("cc", cc), ("mkt", &format!("{lang}-{cc}"))])
        .header("Accept-Language", format!("{lang}-{cc},{lang};q=0.9"))
        .send()
        .await
        .ok()?;
    if !res.status().is_success() {
        return None;
    }
    let html = res.text().await.ok()?;
    // Une page sans bloc de résultats ni mention « aucun résultat » : refus ou vérification.
    let found = parse_bing_web(&html);
    if found.is_empty() && !html.contains("b_no") {
        return None;
    }
    Some(found)
}

static BING_LINK: LazyLock<regex_lite::Regex> =
    LazyLock::new(|| regex_lite::Regex::new(r#"(?s)<h2[^>]*>\s*<a[^>]*?href="([^"]+)"[^>]*>(.*?)</a>"#).expect("regex"));
static BING_SNIPPET: LazyLock<regex_lite::Regex> =
    LazyLock::new(|| regex_lite::Regex::new(r#"(?s)<p[^>]*>(.*?)</p>"#).expect("regex"));

fn parse_bing_web(html: &str) -> Vec<WebResult> {
    html.split(r#"class="b_algo""#)
        .skip(1)
        .filter_map(|block| {
            let link = BING_LINK.captures(block)?;
            let url = bing_target(&unescape_html(&link[1]))?;
            let snippet = BING_SNIPPET.captures(block).map(|c| clean_html(&c[1])).unwrap_or_default();
            Some(WebResult { title: clean_html(&link[2]), url, snippet })
        })
        .collect()
}

/// Lien de suivi de Bing (…/ck/a?…&u=a1<base64>) : l'adresse réelle ; les pages de Bing sont écartées.
fn bing_target(href: &str) -> Option<String> {
    use base64::Engine;
    let url = url::Url::parse(href).ok()?;
    let host = url.host_str().unwrap_or_default();
    if host.ends_with("bing.com") {
        let encoded = url.query_pairs().find(|(k, _)| k == "u")?.1.into_owned();
        let bytes = base64::engine::general_purpose::URL_SAFE_NO_PAD
            .decode(encoded.strip_prefix("a1")?.trim_end_matches('='))
            .ok()?;
        let target = String::from_utf8(bytes).ok()?;
        return (target.starts_with("https://") || target.starts_with("http://")).then_some(target);
    }
    matches!(url.scheme(), "http" | "https").then(|| href.to_string())
}

async fn ddg_web(query: &str, region: &str) -> Option<Vec<WebResult>> {
    let res = HTTP
        .post("https://html.duckduckgo.com/html/")
        .form(&[("q", query), ("kl", region)])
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
    Some(parse_ddg_web(&html))
}

static DDG_LINK: LazyLock<regex_lite::Regex> =
    LazyLock::new(|| regex_lite::Regex::new(r#"(?s)class="result__a"[^>]*?href="([^"]+)"[^>]*>(.*?)</a>"#).expect("regex"));
static DDG_SNIPPET: LazyLock<regex_lite::Regex> =
    LazyLock::new(|| regex_lite::Regex::new(r#"(?s)class="result__snippet"[^>]*>(.*?)</a>"#).expect("regex"));

fn parse_ddg_web(html: &str) -> Vec<WebResult> {
    html.split(r#"<div class="result "#)
        .skip(1)
        // Publicités : classe result--ad sur la balise du bloc.
        .filter(|block| !block[..block.find('>').unwrap_or(0)].contains("result--ad"))
        .filter_map(|block| {
            let link = DDG_LINK.captures(block)?;
            let mut href = unescape_html(&link[1]);
            if let Some(target) = url::Url::parse(&format!("https:{}", href.trim_start_matches("https:")))
                .ok()
                .and_then(|u| u.query_pairs().find(|(k, _)| k == "uddg").map(|(_, v)| v.into_owned()))
            {
                href = target;
            }
            if href.starts_with("//") {
                href = format!("https:{href}");
            }
            if !(href.starts_with("https://") || href.starts_with("http://")) {
                return None;
            }
            let snippet = DDG_SNIPPET.captures(block).map(|c| clean_html(&c[1])).unwrap_or_default();
            Some(WebResult { title: clean_html(&link[2]), url: href, snippet })
        })
        .collect()
}

/// Articles de Wikipédia sur la recherche : une source de plus, au poids réduit.
async fn wikipedia_web(query: &str, region: &str) -> Option<Vec<WebResult>> {
    let (lang, _) = locale(region);
    let data: Value = HTTP
        .get(format!("https://{lang}.wikipedia.org/w/api.php"))
        .query(&[("action", "query"), ("list", "search"), ("srsearch", query), ("srlimit", "3"), ("format", "json"), ("utf8", "1")])
        .send()
        .await
        .ok()?
        .json()
        .await
        .ok()?;
    let hits = data.pointer("/query/search")?.as_array()?;
    Some(
        hits.iter()
            .filter_map(|hit| {
                let title = hit.get("title")?.as_str()?;
                let path = url::form_urlencoded::byte_serialize(title.replace(' ', "_").as_bytes()).collect::<String>();
                Some(WebResult {
                    title: format!("{title} — {}", if lang == "fr" { "Wikipédia" } else { "Wikipedia" }),
                    url: format!("https://{lang}.wikipedia.org/wiki/{path}"),
                    snippet: hit.get("snippet").and_then(Value::as_str).map(clean_html).unwrap_or_default(),
                })
            })
            .collect(),
    )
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

    fn r(url: &str) -> WebResult {
        WebResult { title: url.into(), url: url.into(), snippet: String::new() }
    }

    #[test]
    fn reads_bing_results_and_unwraps_redirects() {
        let html = r#"<ol><li class="b_algo" data-id><div class="b_tpcn"><a class="tilk" href="https://www.bing.com/ck/a?!&amp;&amp;p=1&amp;u=a1aHR0cHM6Ly9jdWlzaW5lLmV4LmZyL2NyZXBlcz94PTE&amp;ntb=1">ex.fr</a></div><h2><a target="_blank" href="https://www.bing.com/ck/a?!&amp;&amp;p=1&amp;u=a1aHR0cHM6Ly9jdWlzaW5lLmV4LmZyL2NyZXBlcz94PTE&amp;ntb=1" h="x"><strong>Cr&#234;pes</strong> : la recette</a></h2><div class="b_caption"><p class="b_lineclamp2"><span class="news_dt">7 avr. 2026</span>&nbsp;&#0183;&#32;P&#226;te l&#233;g&#232;re &amp; rapide</p></div></li><li class="b_algo"><h2><a href="https://direct.example.org/">Direct</a></h2></li><li class="b_algo"><h2><a href="https://www.bing.com/search?q=x">Interne</a></h2></li></ol>"#;
        assert_eq!(
            parse_bing_web(html),
            vec![
                WebResult {
                    title: "Crêpes : la recette".into(),
                    url: "https://cuisine.ex.fr/crepes?x=1".into(),
                    snippet: "7 avr. 2026 · Pâte légère & rapide".into(),
                },
                WebResult { title: "Direct".into(), url: "https://direct.example.org/".into(), snippet: String::new() },
            ]
        );
    }

    #[test]
    fn reads_duckduckgo_results_without_ads() {
        let html = r#"<div class="result results_links result--ad"><a class="result__a" href="https://ad.example/">Pub</a></div><div class="result results_links results_links_deep web-result "><h2 class="result__title"><a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Frust-lang.org%2F&amp;rut=1">Rust</a></h2><a class="result__snippet" href="x">Lang<b>age</b></a></div>"#;
        assert_eq!(
            parse_ddg_web(html),
            vec![WebResult { title: "Rust".into(), url: "https://rust-lang.org/".into(), snippet: "Langage".into() }]
        );
    }

    #[test]
    fn merge_ranks_agreement_first_and_drops_duplicates() {
        let a = vec![r("https://a.fr/"), r("https://b.fr/x"), r("https://c.fr/")];
        let b = vec![r("https://www.b.fr/x/"), r("https://d.fr/")];
        let urls: Vec<_> = merge(&[(1.0, a), (1.0, b)]).into_iter().map(|w| w.url).collect();
        // b.fr/x est trouvé par les deux sources : premier ; la version déjà vue est gardée.
        assert_eq!(urls, ["https://b.fr/x", "https://a.fr/", "https://d.fr/", "https://c.fr/"]);
    }

    #[test]
    fn merge_keeps_the_longest_snippet() {
        let a = vec![r("https://a.fr/")];
        let mut long = r("http://a.fr");
        long.snippet = "Un résumé".into();
        let merged = merge(&[(1.0, a), (0.5, vec![long])]);
        assert_eq!(merged.len(), 1);
        assert_eq!(merged[0].snippet, "Un résumé");
    }

    #[test]
    fn decodes_entities_and_strips_tags() {
        assert_eq!(clean_html("<b>A</b>&amp;B&#x27;s &nbsp; &quot;c&quot;\n  d&#8230;"), "A&B's \"c\" d…");
    }

    #[test]
    fn a_source_answering_off_topic_is_dropped() {
        let poisoned = vec![r("https://youtube.com/premium"), r("https://facebook.com/"), r("https://tauri.app/")];
        assert!(trusted(poisoned, "Rust Tauri").is_none());
        let mut good = vec![r("https://crepes.fr/"), r("https://autre.fr/")];
        good[1].snippet = "La pâte à crêpes".into();
        assert_eq!(trusted(good, "pâte à CRÊPES").map(|l| l.len()), Some(2));
        assert_eq!(trusted(vec![], "rien").map(|l| l.len()), Some(0));
    }

    #[tokio::test]
    #[ignore = "réseau"]
    async fn live_search() {
        for q in ["recette crêpes", "rust tauri", "météo lyon"] {
            let Some(r) = search_web(q.into(), Some("fr-fr".into())).await else {
                println!("{q}: aucune source");
                continue;
            };
            println!("{q}: {} résultats", r.len());
            for w in r.iter().take(5) {
                println!("  {} — {}\n    {}", w.title, w.url, w.snippet.chars().take(90).collect::<String>());
            }
        }
    }
}
