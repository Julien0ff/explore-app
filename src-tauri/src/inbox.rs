//! Liens reçus du système (bureau : lancement, autre instance, macOS ; iPhone : explore://),
//! commun au bureau et au mobile.

/// Liens reçus du système : gardés tant que l'interface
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


#[cfg(test)]
mod tests {
    use super::*;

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

}
