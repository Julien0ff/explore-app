//! Coffre du gestionnaire de mots de passe.
//!
//! Les entrées sont chiffrées (ChaCha20-Poly1305) dans `vault.bin`. La clé est
//! rangée dans le trousseau du système (Windows Credential Manager, Trousseau
//! macOS, Secret Service sous Linux). Si le trousseau est indisponible, la clé
//! est stockée dans un fichier lisible uniquement par l'utilisateur.

use chacha20poly1305::aead::{Aead, AeadCore, KeyInit, OsRng};
use chacha20poly1305::{ChaCha20Poly1305, Key, Nonce};
use serde_json::Value;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};

const SERVICE: &str = "com.explore.browser";
const ACCOUNT: &str = "vault-key";

fn data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

fn to_hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn from_hex(s: &str) -> Option<Vec<u8>> {
    (0..s.len())
        .step_by(2)
        .map(|i| s.get(i..i + 2).and_then(|h| u8::from_str_radix(h, 16).ok()))
        .collect()
}

fn key(dir: &Path) -> Result<Key, String> {
    let entry = keyring::Entry::new(SERVICE, ACCOUNT).ok();
    let fallback = dir.join("vault.key");

    let stored = entry
        .as_ref()
        .and_then(|e| e.get_password().ok())
        .or_else(|| std::fs::read_to_string(&fallback).ok());
    if let Some(bytes) = stored.and_then(|h| from_hex(h.trim())).filter(|b| b.len() == 32) {
        return Ok(*Key::from_slice(&bytes));
    }

    let fresh = ChaCha20Poly1305::generate_key(&mut OsRng);
    let hex = to_hex(&fresh);
    let saved = entry.as_ref().is_some_and(|e| e.set_password(&hex).is_ok());
    if !saved {
        std::fs::write(&fallback, &hex).map_err(|e| e.to_string())?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = std::fs::set_permissions(&fallback, std::fs::Permissions::from_mode(0o600));
        }
    }
    Ok(fresh)
}

fn seal(key: &Key, plain: &[u8]) -> Result<Vec<u8>, String> {
    let cipher = ChaCha20Poly1305::new(key);
    let nonce = ChaCha20Poly1305::generate_nonce(&mut OsRng);
    let mut out = nonce.to_vec();
    out.extend(cipher.encrypt(&nonce, plain).map_err(|_| "chiffrement impossible")?);
    Ok(out)
}

fn open(key: &Key, sealed: &[u8]) -> Result<Vec<u8>, String> {
    if sealed.len() < 12 {
        return Err("coffre corrompu".into());
    }
    let (nonce, data) = sealed.split_at(12);
    ChaCha20Poly1305::new(key)
        .decrypt(Nonce::from_slice(nonce), data)
        .map_err(|_| "coffre illisible (clé différente ?)".into())
}

#[tauri::command]
pub fn vault_load(app: AppHandle) -> Result<Value, String> {
    let dir = data_dir(&app)?;
    let Ok(sealed) = std::fs::read(dir.join("vault.bin")) else {
        return Ok(Value::Array(vec![]));
    };
    let plain = open(&key(&dir)?, &sealed)?;
    serde_json::from_slice(&plain).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn vault_save(app: AppHandle, entries: Value) -> Result<(), String> {
    let dir = data_dir(&app)?;
    let plain = serde_json::to_vec(&entries).map_err(|e| e.to_string())?;
    let sealed = seal(&key(&dir)?, &plain)?;
    let tmp = dir.join("vault.bin.tmp");
    std::fs::write(&tmp, sealed).map_err(|e| e.to_string())?;
    std::fs::rename(tmp, dir.join("vault.bin")).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn roundtrip_and_tamper_detection() {
        let k = ChaCha20Poly1305::generate_key(&mut OsRng);
        let sealed = seal(&k, b"[1,2,3]").unwrap();
        assert_eq!(open(&k, &sealed).unwrap(), b"[1,2,3]");
        let mut bad = sealed.clone();
        *bad.last_mut().unwrap() ^= 1;
        assert!(open(&k, &bad).is_err());
        let other = ChaCha20Poly1305::generate_key(&mut OsRng);
        assert!(open(&other, &sealed).is_err());
    }

    #[test]
    fn hex_roundtrip() {
        assert_eq!(from_hex(&to_hex(&[0, 15, 255])).unwrap(), vec![0, 15, 255]);
        assert!(from_hex("zz").is_none());
    }
}
