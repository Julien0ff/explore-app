//! Statut « En train de naviguer sur Explore » sur Discord (désactivable).

use discord_rich_presence::{activity, DiscordIpc, DiscordIpcClient};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::State;

const CLIENT_ID: &str = "1471632125148135679";
/// Icône servie par le site plutôt qu'une image de l'application Discord : Discord garde ces
/// dernières longtemps en cache, l'ancien logo restait affiché. Changer `v` force le rafraîchissement.
const LOGO: &str = "https://explore.thefoxy.me/assets/icon.png?v=2";

pub struct Presence(pub Arc<AtomicBool>);

pub fn spawn(enabled: Arc<AtomicBool>) {
    std::thread::Builder::new()
        .name("discord-presence".into())
        .spawn(move || {
            let started = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs() as i64).unwrap_or(0);
            let mut client: Option<DiscordIpcClient> = None;
            loop {
                if enabled.load(Ordering::Relaxed) {
                    if client.is_none() {
                        client = DiscordIpcClient::new(CLIENT_ID)
                            .ok()
                            .and_then(|mut c| c.connect().ok().map(|_| c));
                    }
                    if let Some(c) = client.as_mut() {
                        let act = activity::Activity::new()
                            .details("En train de naviguer sur Explore")
                            .timestamps(activity::Timestamps::new().start(started))
                            .assets(activity::Assets::new().large_image(LOGO).large_text("Explore"))
                            .buttons(vec![
                                activity::Button::new("Rejoindre le Discord", "https://discord.gg/sjqwhXahtc"),
                                activity::Button::new("Site web", "https://explore.thefoxy.me"),
                            ]);
                        if c.set_activity(act).is_err() {
                            client = None;
                        }
                    }
                } else if let Some(mut c) = client.take() {
                    let _ = c.clear_activity();
                    let _ = c.close();
                }
                std::thread::sleep(Duration::from_secs(15));
            }
        })
        .ok();
}

#[tauri::command]
pub fn presence_set(state: State<Presence>, enabled: bool) {
    state.0.store(enabled, Ordering::Relaxed);
}
