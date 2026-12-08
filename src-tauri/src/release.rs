//! Dernière version publiée d'Explore (releases GitHub du projet) : mises à jour de l'app Android.
//! Le bureau passe par le plugin de mise à jour de Tauri (fichier latest.json signé).

use serde::Serialize;
use std::time::Duration;

const LATEST: &str = "https://api.github.com/repos/Julien0ff/explore-app/releases/latest";

#[derive(Serialize, Debug, PartialEq)]
pub struct Release {
    pub version: String,
    pub url: String,
}

/// « v2.3.1 » ou « 2.3.1 » → [2, 3, 1] (les parties illisibles comptent pour 0).
fn parts(version: &str) -> Vec<u64> {
    version.trim_start_matches('v').split(['.', '-']).take(3).map(|p| p.parse().unwrap_or(0)).collect()
}

fn is_newer(candidate: &str, current: &str) -> bool {
    parts(candidate) > parts(current)
}

/// Version plus récente que celle-ci, avec l'adresse du fichier dont le nom finit par `suffix`.
fn pick(release: &serde_json::Value, current: &str, suffix: &str) -> Option<Release> {
    let tag = release.get("tag_name")?.as_str()?;
    if !is_newer(tag, current) {
        return None;
    }
    let url = release.get("assets")?.as_array()?.iter().find_map(|a| {
        let name = a.get("name")?.as_str()?;
        let url = a.get("browser_download_url")?.as_str()?;
        (name.ends_with(suffix) && url.starts_with("https://github.com/Julien0ff/explore-app/releases/download/")).then(|| url.to_string())
    })?;
    Some(Release { version: tag.trim_start_matches('v').to_string(), url })
}

/// Nouvelle version disponible pour ce fichier (« _android.apk »), ou rien.
#[tauri::command]
pub async fn latest_release(suffix: String) -> Option<Release> {
    let client = reqwest::Client::builder().user_agent("Explore").timeout(Duration::from_secs(10)).build().ok()?;
    let res = client.get(LATEST).header("Accept", "application/vnd.github+json").send().await.ok()?;
    if !res.status().is_success() {
        return None;
    }
    let data: serde_json::Value = res.json().await.ok()?;
    pick(&data, env!("CARGO_PKG_VERSION"), &suffix)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn compares_versions_by_number() {
        assert!(is_newer("v2.3.1", "2.3.0"));
        assert!(is_newer("2.10.0", "2.9.9"));
        assert!(!is_newer("v2.3.0", "2.3.0"));
        assert!(!is_newer("2.2.9", "2.3.0"));
    }

    #[test]
    fn picks_the_matching_file_of_a_newer_release() {
        let base = "https://github.com/Julien0ff/explore-app/releases/download/v2.4.0/";
        let release = json!({ "tag_name": "v2.4.0", "assets": [
            { "name": "Explore_2.4.0_x64-setup.exe", "browser_download_url": format!("{base}Explore_2.4.0_x64-setup.exe") },
            { "name": "Explore_2.4.0_android.apk", "browser_download_url": format!("{base}Explore_2.4.0_android.apk") },
        ]});
        assert_eq!(
            pick(&release, "2.3.0", "_android.apk"),
            Some(Release { version: "2.4.0".into(), url: format!("{base}Explore_2.4.0_android.apk") })
        );
        assert_eq!(pick(&release, "2.4.0", "_android.apk"), None);
        assert_eq!(pick(&release, "2.3.0", "_iphone.ipa"), None);
    }

    #[test]
    fn ignores_files_hosted_elsewhere() {
        let release = json!({ "tag_name": "v9.0.0", "assets": [
            { "name": "x_android.apk", "browser_download_url": "https://evil.example/x_android.apk" },
        ]});
        assert_eq!(pick(&release, "2.3.0", "_android.apk"), None);
    }
}
