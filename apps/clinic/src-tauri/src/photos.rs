use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use base64::Engine as _;

/// Attachment bytes live on the filesystem beside the SQLite document: one
/// file per attachment under `<app data dir>/photos/`, named by the
/// attachment id. The document carries only metadata (types.ts `Attachment`),
/// so storing, browsing and deleting a photo never rewrites clinical records.
/// The cloud tier later syncs these files up; nothing here changes.
pub struct PhotoStore {
    dir: Mutex<PathBuf>,
}

pub fn init(data_dir: &Path) -> Result<PhotoStore, String> {
    let dir = data_dir.join("photos");
    fs::create_dir_all(&dir).map_err(|e| format!("failed to create photo directory: {e}"))?;
    Ok(PhotoStore {
        dir: Mutex::new(dir),
    })
}

fn key_path(store: &PhotoStore, key: &str) -> Result<PathBuf, String> {
    // Keys are generated ids joined with their extension; anything carrying a
    // separator or a `..` is rejected, never resolved.
    if key.is_empty()
        || key.len() > 128
        || key
            .split(['/', '\\'])
            .any(|part| part.is_empty() || part == "." || part == "..")
    {
        return Err("invalid photo key".to_string());
    }
    Ok(store.dir.lock().map_err(|e| e.to_string())?.join(key))
}

/// Stores a data URL (`data:<mime>;base64,<payload>`) as a photo file and
/// returns the storage key `<id>.<ext>`. Writes are atomic: the bytes land in
/// a temp file first, then rename into place.
pub fn save(store: &PhotoStore, id: &str, data_url: &str) -> Result<String, String> {
    let payload = data_url
        .strip_prefix("data:")
        .and_then(|rest| rest.split_once(','))
        .map(|(_, payload)| payload)
        .ok_or_else(|| "expected a data URL".to_string())?;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(payload)
        .map_err(|e| format!("invalid base64 payload: {e}"))?;
    let ext = match mime_type(data_url) {
        Some("image/jpeg") => "jpg",
        Some("image/png") => "png",
        Some("image/webp") => "webp",
        Some("image/gif") => "gif",
        Some("application/pdf") => "pdf",
        _ => "bin",
    };
    let key = format!("{id}.{ext}");
    let path = key_path(store, &key)?;
    let temp = path.with_extension("tmp");
    fs::write(&temp, &bytes).map_err(|e| format!("failed to write photo: {e}"))?;
    fs::rename(&temp, &path).map_err(|e| format!("failed to finalize photo: {e}"))?;
    Ok(key)
}

/// Loads a photo file back as a data URL for the webview's <img>/<embed>.
pub fn load(store: &PhotoStore, key: &str) -> Result<String, String> {
    let bytes =
        fs::read(key_path(store, key)?).map_err(|e| format!("failed to read photo: {e}"))?;
    let mime = match key.rsplit('.').next() {
        Some("jpg") => "image/jpeg",
        Some("png") => "image/png",
        Some("webp") => "image/webp",
        Some("gif") => "image/gif",
        Some("pdf") => "application/pdf",
        _ => "application/octet-stream",
    };
    Ok(format!(
        "data:{mime};base64,{}",
        base64::engine::general_purpose::STANDARD.encode(bytes)
    ))
}

pub fn delete(store: &PhotoStore, key: &str) -> Result<(), String> {
    let path = key_path(store, key)?;
    match fs::remove_file(&path) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(format!("failed to delete photo: {e}")),
    }
}

fn mime_type(data_url: &str) -> Option<&str> {
    let rest = data_url.strip_prefix("data:")?;
    rest.split(';').next()
}

#[cfg(test)]
mod tests {
    use super::{delete, init, load, save};
    use base64::Engine as _;

    #[test]
    fn save_load_roundtrip_and_delete() {
        let dir = tempfile::tempdir().expect("temp dir");
        let store = init(dir.path()).expect("init");
        let bytes = b"jpeg-bytes";
        let data_url = format!(
            "data:image/jpeg;base64,{}",
            base64::engine::general_purpose::STANDARD.encode(bytes)
        );
        let key = save(&store, "photo-1", &data_url).expect("save");
        assert_eq!(key, "photo-1.jpg");
        let loaded = load(&store, &key).expect("load");
        assert!(loaded.starts_with("data:image/jpeg;base64,"));
        assert!(loaded.ends_with(
            base64::engine::general_purpose::STANDARD
                .encode(bytes)
                .as_str()
        ));
        delete(&store, &key).expect("delete");
        assert!(load(&store, &key).is_err(), "deleted photo must not load");
        // Deleting again is idempotent.
        assert!(delete(&store, &key).is_ok());
    }

    #[test]
    fn rejects_path_traversal_and_bad_payloads() {
        let dir = tempfile::tempdir().expect("temp dir");
        let store = init(dir.path()).expect("init");
        assert!(save(&store, "../escape", "data:image/jpeg;base64,AAA").is_err());
        assert!(save(&store, "ok-id", "not-a-data-url").is_err());
        assert!(save(&store, "ok-id", "data:image/jpeg;base64,!!!not-base64!!!").is_err());
        assert!(load(&store, "../../etc/passwd").is_err());
    }
}
