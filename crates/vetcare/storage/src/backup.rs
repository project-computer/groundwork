//! The backup container (docs/BACKEND.md B1.1): one ZIP holding
//! `manifest.json`, `document.json`, the photo files the document refers
//! to, and — since format v2 — `pharmacy.json`, the pharmacy document.
//! A backup is what the clinic copies to a USB stick, restores from, and
//! — in the cloud phase — what the server receives. Restore checks everything
//! before changing anything, keeps a rollback backup of the current data, and
//! rewrites the Attachment storage fields to fit this platform. A v1
//! (clinic-only) backup still restores: it replaces the clinic document and
//! leaves the pharmacy document untouched.

use std::fs;
use std::io::Read;
use std::io::Write;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

use crate::clinic;
use crate::db::{self, Db};
use crate::pharmacy;
use crate::photos::{self, PhotoStore};

pub const FORMAT: &str = "vetcare-backup";
/// Current container version: carries both the clinic and pharmacy documents.
pub const FORMAT_VERSION: i64 = 2;
/// The pre-pharmacy container: clinic document and photos only. Still
/// restorable — the pharmacy document is left untouched.
pub const LEGACY_FORMAT_VERSION: i64 = 1;
const MANIFEST_ENTRY: &str = "manifest.json";
const DOCUMENT_ENTRY: &str = "document.json";
const PHARMACY_ENTRY: &str = "pharmacy.json";
const PHOTO_PREFIX: &str = "photos/";
/// Local snapshots kept beside the database (docs/BACKEND.md B1.3).
const SNAPSHOT_KEEP: usize = 7;

fn app_version() -> &'static str {
    env!("CARGO_PKG_VERSION")
}

fn sha256_hex(bytes: &[u8]) -> String {
    let digest = Sha256::digest(bytes);
    let mut out = String::with_capacity(digest.len() * 2);
    for byte in digest.iter() {
        out.push_str(&format!("{byte:02x}"));
    }
    out
}

/// One file inside the container, with the hash that restore re-checks.
#[derive(Serialize, Deserialize, Clone)]
pub struct BackupEntry {
    /// `photos/<storageKey>` — always the attachment id plus an extension.
    pub name: String,
    pub bytes: u64,
    pub sha256: String,
}

/// `manifest.json`: what the backup holds and how to verify it. The web
/// build (TypeScript) produces the same schema — see shared/api/backup.ts.
#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct BackupManifest {
    pub format: String,
    pub version: i64,
    pub created_at: String,
    pub app_version: String,
    pub clinic: Value,
    pub counts: Value,
    /// The pharmacy identity `{id, name}`; absent in v1 (clinic-only) backups.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pharmacy: Option<Value>,
    /// Pharmacy collection counts, shown before a restore is confirmed;
    /// absent in v1 backups.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pharmacy_counts: Option<Value>,
    pub document_sha256: String,
    /// Hash of `pharmacy.json`; absent in v1 backups.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pharmacy_sha256: Option<String>,
    pub entries: Vec<BackupEntry>,
    #[serde(default)]
    pub missing: Vec<String>,
}

/// What a restore did, for the UI to report to the clinic.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RestoreOutcome {
    pub manifest: BackupManifest,
    /// The restored document, for the store to hydrate with.
    pub document: Value,
    /// The restored pharmacy document, when the backup carried one (v2).
    /// A v1 backup restores the clinic document only and this stays `None`,
    /// so the caller leaves the current pharmacy document untouched.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pharmacy_document: Option<Value>,
    /// Whether the backup carried pharmacy records that were restored.
    pub has_pharmacy_records: bool,
    /// Rollback backup written before anything was replaced, if there was
    /// data to roll back.
    pub rollback_path: Option<String>,
}

#[derive(Serialize)]
pub struct SnapshotSummary {
    pub file: String,
    /// Full path, so the UI can hand it straight back to inspect/restore.
    pub path: String,
    pub manifest: BackupManifest,
}

fn photo_entry_name(storage_key: &str) -> String {
    format!("{PHOTO_PREFIX}{storage_key}")
}

/// Collection counts for the manifest, shown before a restore is confirmed.
fn counts_of(state: &Value) -> Value {
    let mut counts = serde_json::Map::new();
    if let Some(obj) = state.as_object() {
        for (key, value) in obj {
            let count = value.as_array().map(Vec::len).unwrap_or(1);
            counts.insert(key.clone(), json!(count));
        }
    }
    Value::Object(counts)
}

/// Parses `photos/<storageKey>` into the storage key, rejecting anything that
/// would escape the photo directory.
fn photo_key_from_entry(name: &str) -> Result<String, String> {
    let key = name
        .strip_prefix(PHOTO_PREFIX)
        .ok_or_else(|| format!("unexpected backup entry: {name}"))?;
    if key.is_empty()
        || key.len() > 128
        || key
            .split(['/', '\\'])
            .any(|part| part.is_empty() || part == "." || part == "..")
    {
        return Err(format!("invalid backup photo entry: {name}"));
    }
    Ok(key.to_string())
}

/// Attachment ids that must have bytes on this platform.
fn referenced_keys(state: &Value) -> Vec<String> {
    let mut keys = Vec::new();
    if let Some(list) = state.get("attachments").and_then(Value::as_array) {
        for attachment in list {
            if attachment.get("storage").and_then(Value::as_str) == Some("local-file")
                && let Some(key) = attachment.get("storageKey").and_then(Value::as_str)
            {
                keys.push(key.to_string());
            }
        }
    }
    keys
}

fn write_zip(
    path: &Path,
    build: impl FnOnce(&mut ZipWriter<fs::File>) -> Result<(), String>,
) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("failed to create backup directory: {e}"))?;
    }
    let file = fs::File::create(path).map_err(|e| format!("failed to create backup file: {e}"))?;
    let mut writer = ZipWriter::new(file);
    build(&mut writer)?;
    // `finish` hands the underlying file back; the backup is its bytes.
    writer.finish().map_err(zip_error).map(|_| ())
}

fn zip_error(error: zip::result::ZipError) -> String {
    format!("backup container error: {error}")
}

fn add_entry(writer: &mut ZipWriter<fs::File>, name: &str, bytes: &[u8]) -> Result<(), String> {
    let options = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);
    writer.start_file(name, options).map_err(zip_error)?;
    writer
        .write_all(bytes)
        .map_err(|error| format!("backup container error: {error}"))
}

/// Backfills pharmacy collections a legacy document predates, mirroring the
/// frontend loader (`parsePharmacyState`): a stored pharmacy document from
/// an older build must still be backed up, not block the backup.
fn backfill_pharmacy_collections(mut state: Value) -> Value {
    if let Some(obj) = state.as_object_mut() {
        for key in pharmacy::collections() {
            obj.entry(key.clone()).or_insert_with(|| json!([]));
        }
    }
    state
}

/// Writes the clinic-only (v1) container; missing files are listed in `missing`.
pub fn create(state: &Value, store: &PhotoStore, path: &Path) -> Result<BackupManifest, String> {
    create_with_pharmacy(state, None, store, path)
}

/// Writes the container with an optional pharmacy document. When a pharmacy
/// document is given the container is format v2 and carries `pharmacy.json`
/// with its hash and counts in the manifest; without one it is the v1
/// clinic-only container. The TypeScript side writes the same schema.
pub fn create_with_pharmacy(
    state: &Value,
    pharmacy: Option<&Value>,
    store: &PhotoStore,
    path: &Path,
) -> Result<BackupManifest, String> {
    clinic::validate_state(state)?;
    let document_json = serde_json::to_string_pretty(state)
        .map_err(|e| format!("failed to serialize the document: {e}"))?;
    let document_bytes = document_json.as_bytes();
    let document_sha256 = sha256_hex(document_bytes);

    // The pharmacy document is serialized from its backfilled copy, so the
    // bytes in the container always carry every collection.
    let pharmacy_document =
        pharmacy.map(|document| backfill_pharmacy_collections(document.clone()));
    if let Some(document) = &pharmacy_document {
        pharmacy::validate_state(document)?;
    }
    let pharmacy_json = match &pharmacy_document {
        Some(document) => Some(
            serde_json::to_string_pretty(document)
                .map_err(|e| format!("failed to serialize the pharmacy document: {e}"))?,
        ),
        None => None,
    };
    let pharmacy_bytes = pharmacy_json.as_ref().map(|json| json.as_bytes());

    let mut entries = Vec::new();
    let mut missing = Vec::new();
    if let Some(list) = state.get("attachments").and_then(Value::as_array) {
        for attachment in list {
            let (id, storage, storage_key) = (
                attachment
                    .get("id")
                    .and_then(Value::as_str)
                    .unwrap_or_default()
                    .to_string(),
                attachment
                    .get("storage")
                    .and_then(Value::as_str)
                    .unwrap_or_default()
                    .to_string(),
                attachment
                    .get("storageKey")
                    .and_then(Value::as_str)
                    .unwrap_or_default()
                    .to_string(),
            );
            if storage != "local-file" {
                continue;
            }
            let bytes = match photos::read_bytes(store, &storage_key) {
                Ok(bytes) => bytes,
                Err(_) => {
                    missing.push(id);
                    continue;
                }
            };
            entries.push(BackupEntry {
                name: photo_entry_name(&storage_key),
                bytes: bytes.len() as u64,
                sha256: sha256_hex(&bytes),
            });
        }
    }

    let manifest = BackupManifest {
        format: FORMAT.to_string(),
        version: if pharmacy_document.is_some() {
            FORMAT_VERSION
        } else {
            LEGACY_FORMAT_VERSION
        },
        created_at: db::utc_now(),
        app_version: app_version().to_string(),
        clinic: json!({
            "id": state.get("clinic").and_then(|c| c.get("id")).and_then(Value::as_str).unwrap_or_default(),
            "name": state.get("clinic").and_then(|c| c.get("name")).and_then(Value::as_str).unwrap_or_default(),
        }),
        counts: counts_of(state),
        pharmacy: pharmacy_document.as_ref().map(|document| {
            json!({
                "id": document.get("pharmacy").and_then(|p| p.get("id")).and_then(Value::as_str).unwrap_or_default(),
                "name": document.get("pharmacy").and_then(|p| p.get("name")).and_then(Value::as_str).unwrap_or_default(),
            })
        }),
        pharmacy_counts: pharmacy_document.as_ref().map(counts_of),
        document_sha256,
        pharmacy_sha256: pharmacy_bytes.map(sha256_hex),
        entries,
        missing,
    };

    let manifest_json = serde_json::to_string_pretty(&manifest)
        .map_err(|e| format!("failed to serialize the manifest: {e}"))?;
    write_zip(path, |writer| {
        add_entry(writer, MANIFEST_ENTRY, manifest_json.as_bytes())?;
        add_entry(writer, DOCUMENT_ENTRY, document_bytes)?;
        if let Some(bytes) = pharmacy_bytes {
            add_entry(writer, PHARMACY_ENTRY, bytes)?;
        }
        for entry in &manifest.entries {
            let key = photo_key_from_entry(&entry.name)?;
            let bytes = photos::read_bytes(store, &key)?;
            add_entry(writer, &entry.name, &bytes)?;
        }
        Ok(())
    })?;
    Ok(manifest)
}

fn read_entry(archive: &mut ZipArchive<fs::File>, name: &str) -> Result<Vec<u8>, String> {
    let mut entry = archive
        .by_name(name)
        .map_err(|_| format!("backup entry {name} is missing"))?;
    let mut bytes = Vec::new();
    entry
        .read_to_end(&mut bytes)
        .map_err(|e| format!("backup entry {name} is unreadable: {e}"))?;
    Ok(bytes)
}

fn read_manifest(path: &Path) -> Result<(BackupManifest, ZipArchive<fs::File>), String> {
    let file = fs::File::open(path).map_err(|e| format!("failed to open the backup: {e}"))?;
    let mut archive =
        ZipArchive::new(file).map_err(|e| format!("this file is not a readable backup: {e}"))?;
    let manifest_bytes = read_entry(&mut archive, MANIFEST_ENTRY)?;
    let manifest: BackupManifest = serde_json::from_slice(&manifest_bytes)
        .map_err(|_| "this file is not a VetCare backup (manifest unreadable)".to_string())?;
    if manifest.format != FORMAT {
        return Err("this file is not a VetCare backup".to_string());
    }
    if manifest.version > FORMAT_VERSION {
        return Err(
            "this backup comes from a newer VetCare format — update VetCare first".to_string(),
        );
    }
    Ok((manifest, archive))
}

/// Reads the manifest without verifying hashes — for the confirm dialog.
pub fn inspect(path: &Path) -> Result<BackupManifest, String> {
    let (manifest, _) = read_manifest(path)?;
    Ok(manifest)
}

/// "1.2.3" → (1, 2, 3); a backup from a newer app must not be restored.
fn version_tuple(version: &str) -> (u64, u64, u64) {
    let mut parts = [0u64; 3];
    for (index, part) in version.split('.').take(3).enumerate() {
        parts[index] = part.parse().unwrap_or(0);
    }
    (parts[0], parts[1], parts[2])
}

/// An old document may predate a collection; the frontend loader backfills
/// them on open (`parseClinicState`), and so does every read from storage here
/// — a clinic upgrading from an old build still gets a safety snapshot and a
/// rollback backup before it edits anything. A present but non-array
/// collection is still refused by `validate_state`.
fn backfill_collections(mut state: Value) -> Value {
    if let Some(obj) = state.as_object_mut() {
        for key in crate::clinic::collections() {
            obj.entry(key.clone()).or_insert_with(|| json!([]));
        }
    }
    state
}

/// The stored document, ready to back up (null when nothing is saved yet).
fn stored_state(db: &Db) -> Result<Value, String> {
    Ok(backfill_collections(clinic::state_load(db)?))
}

/// The stored pharmacy document, ready to back up (null when none saved yet).
fn stored_pharmacy(db: &Db) -> Result<Value, String> {
    Ok(backfill_pharmacy_collections(pharmacy::state_load(db)?))
}

/// Restores a backup after checking every byte. Order matters: validate the
/// container and the document, keep the current data as a rollback backup,
/// and only then replace the document and the photo files.
pub fn restore(db: &Db, store: &PhotoStore, path: &Path) -> Result<RestoreOutcome, String> {
    let (manifest, mut archive) = read_manifest(path)?;
    if version_tuple(&manifest.app_version) > version_tuple(app_version()) {
        return Err(format!(
            "this backup was made by VetCare {} — update VetCare first",
            manifest.app_version
        ));
    }

    let document_bytes = read_entry(&mut archive, DOCUMENT_ENTRY)?;
    let actual = sha256_hex(&document_bytes);
    if actual != manifest.document_sha256 {
        return Err("the backup's records failed their integrity check".to_string());
    }
    let mut document: Value = serde_json::from_slice(&document_bytes)
        .map_err(|_| "the backup's records are not a clinic document".to_string())?;
    clinic::validate_state(&document)?;

    // A v2 backup must carry pharmacy records that pass their hash and the
    // pharmacy guard before anything is replaced; a v1 backup has none, so
    // the current pharmacy document is left untouched below.
    let has_pharmacy_records = manifest.version >= FORMAT_VERSION;
    let pharmacy_document: Option<Value> = if has_pharmacy_records {
        let expected = manifest.pharmacy_sha256.as_deref().ok_or_else(|| {
            "the backup's pharmacy records are missing from the manifest".to_string()
        })?;
        let pharmacy_bytes = read_entry(&mut archive, PHARMACY_ENTRY)?;
        if sha256_hex(&pharmacy_bytes) != expected {
            return Err("the backup's pharmacy records failed their integrity check".to_string());
        }
        let parsed: Value = serde_json::from_slice(&pharmacy_bytes)
            .map_err(|_| "the backup's records are not a pharmacy document".to_string())?;
        let document = backfill_pharmacy_collections(parsed);
        pharmacy::validate_state(&document)?;
        Some(document)
    } else {
        None
    };

    // Every photo entry must belong to an Attachment in the document, and
    // every Attachment that expects a local file must have one (or be listed
    // as missing when the backup was made).
    let mut verified: Vec<(String, Vec<u8>)> = Vec::new();
    for entry in &manifest.entries {
        let key = photo_key_from_entry(&entry.name)?;
        let bytes = read_entry(&mut archive, &entry.name)?;
        if bytes.len() as u64 != entry.bytes || sha256_hex(&bytes) != entry.sha256 {
            return Err(format!(
                "backup file {} failed its integrity check",
                entry.name
            ));
        }
        let known = document
            .get("attachments")
            .and_then(Value::as_array)
            .is_some_and(|list| {
                list.iter().any(|attachment| {
                    attachment.get("storageKey").and_then(Value::as_str) == Some(key.as_str())
                        || attachment.get("id").and_then(Value::as_str)
                            == key.rsplit_once('.').map(|(stem, _)| stem)
                })
            });
        if !known {
            return Err(format!(
                "backup file {} does not belong to the records",
                entry.name
            ));
        }
        verified.push((key, bytes));
    }
    let restored_keys: Vec<&String> = verified.iter().map(|(key, _)| key).collect();
    let missing_now = referenced_keys(&document)
        .into_iter()
        .filter(|key| !restored_keys.contains(&key))
        .count();
    if missing_now > manifest.missing.len() {
        return Err("the backup is missing photo files it promises".to_string());
    }

    // Rollback first: the current records become a backup file, so a restore
    // is always reversible.
    let rollback_path = match stored_state(db) {
        Ok(current) if !current.is_null() => {
            let name = format!(
                "rollback-{}.zip",
                chrono::Utc::now().format("%Y%m%d-%H%M%S")
            );
            let path = snapshot_dir(store).join(name);
            // The rollback carries the current pharmacy document exactly
            // when this restore is about to replace it (a v2 backup), so
            // the restore stays reversible for both documents.
            let current_pharmacy = if has_pharmacy_records {
                match stored_pharmacy(db) {
                    Ok(document) if !document.is_null() => Some(document),
                    _ => None,
                }
            } else {
                None
            };
            create_with_pharmacy(&current, current_pharmacy.as_ref(), store, &path)?;
            Some(path.to_string_lossy().to_string())
        }
        _ => None,
    };

    // Rewrite where the bytes live: after a restore they are local files on
    // this platform, whatever the backup came from.
    if let Some(list) = document
        .get_mut("attachments")
        .and_then(Value::as_array_mut)
    {
        for attachment in list {
            let matches_backup = |key: &String, attachment: &Value| {
                attachment.get("storageKey").and_then(Value::as_str) == Some(key.as_str())
                    || attachment.get("id").and_then(Value::as_str)
                        == key.rsplit_once('.').map(|(stem, _)| stem)
            };
            if let Some((key, _)) = verified
                .iter()
                .find(|(key, _)| matches_backup(key, attachment))
            {
                if let Some(obj) = attachment.as_object_mut() {
                    obj.insert("storage".to_string(), json!("local-file"));
                    obj.insert("storageKey".to_string(), json!(key));
                }
            } else if attachment.get("storage").and_then(Value::as_str) == Some("local-idb") {
                // Bytes that stayed in the browser build are not on this device.
                if let Some(obj) = attachment.as_object_mut() {
                    obj.insert("storage".to_string(), json!("cloud"));
                    obj.remove("storageKey");
                }
            }
        }
    }

    // Everything is verified: replace the document, then the files. A v2
    // backup also replaces the pharmacy document; a v1 backup leaves it
    // exactly as it was.
    clinic::state_save(db, &document)?;
    if let Some(pharmacy_document) = &pharmacy_document {
        pharmacy::state_save(db, pharmacy_document)?;
    }
    for (key, bytes) in &verified {
        photos::write_bytes(store, key, bytes)?;
    }
    photos::prune_except(store, &referenced_keys(&document))?;

    Ok(RestoreOutcome {
        manifest,
        document,
        pharmacy_document,
        has_pharmacy_records,
        rollback_path,
    })
}

fn snapshot_dir(store: &PhotoStore) -> PathBuf {
    let photos_dir = photos::dir(store);
    photos_dir
        .parent()
        .map(|parent| parent.join("snapshots"))
        .unwrap_or_else(|| PathBuf::from("snapshots"))
}

/// Daily at startup, last seven kept; v2 when a pharmacy document is saved, else v1.
pub fn create_daily_snapshot(db: &Db, store: &PhotoStore) -> Result<Option<PathBuf>, String> {
    let dir = snapshot_dir(store);
    let today = chrono::Utc::now().format("%Y-%m-%d");
    let target = dir.join(format!("snapshot-{today}.zip"));
    if target.exists() {
        return Ok(None);
    }
    let state = stored_state(db)?;
    if state.is_null() {
        return Ok(None);
    }
    let pharmacy = stored_pharmacy(db)?;
    let pharmacy = if pharmacy.is_null() {
        None
    } else {
        Some(&pharmacy)
    };
    create_with_pharmacy(&state, pharmacy, store, &target)?;
    prune_snapshots(&dir)?;
    Ok(Some(target))
}

fn prune_snapshots(dir: &Path) -> Result<(), String> {
    let mut snapshots: Vec<PathBuf> = fs::read_dir(dir)
        .map_err(|e| format!("failed to read snapshots: {e}"))?
        .filter_map(|entry| entry.ok().map(|entry| entry.path()))
        .filter(|path| path.extension().is_some_and(|ext| ext == "zip"))
        .collect();
    if snapshots.len() <= SNAPSHOT_KEEP {
        return Ok(());
    }
    snapshots.sort();
    let extra = snapshots.len() - SNAPSHOT_KEEP;
    for path in snapshots.into_iter().take(extra) {
        let _ = fs::remove_file(path);
    }
    Ok(())
}

/// The local snapshots, newest first, with their manifests for the list UI.
pub fn list_snapshots(store: &PhotoStore) -> Result<Vec<SnapshotSummary>, String> {
    let dir = snapshot_dir(store);
    let mut summaries = Vec::new();
    let paths = match fs::read_dir(&dir) {
        Ok(entries) => entries
            .filter_map(|entry| entry.ok().map(|entry| entry.path()))
            .filter(|path| path.extension().is_some_and(|ext| ext == "zip"))
            .collect::<Vec<PathBuf>>(),
        Err(_) => return Ok(summaries),
    };
    for path in paths {
        if let Ok(manifest) = inspect(&path) {
            summaries.push(SnapshotSummary {
                file: path
                    .file_name()
                    .map(|name| name.to_string_lossy().to_string())
                    .unwrap_or_default(),
                path: path.to_string_lossy().to_string(),
                manifest,
            });
        }
    }
    summaries.sort_by(|a, b| b.file.cmp(&a.file));
    Ok(summaries)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn sample_state() -> Value {
        json!({
            "clinic": { "id": "clinic-01", "name": "Baan Sathorn Animal Clinic", "timezone": "Asia/Bangkok", "currency": "THB", "setupComplete": true },
            "owners": [],
            "patients": [ { "id": "p-1", "ownerId": "o-1", "mrn": "PT-2026-0001", "name": "Moo Daeng", "species": "Dog", "breed": "", "sex": "Male", "birthDate": "2021-03-12", "allergies": [], "medicalAlerts": [], "version": 1 } ],
            "appointments": [],
            "visits": [],
            "attachments": [ { "id": "att-1", "patientId": "p-1", "kind": "photo", "caption": "wound", "mime": "image/jpeg", "bytes": 9, "storage": "local-file", "storageKey": "att-1.jpg", "contentHash": "aa", "createdAt": "2026-12-07T09:00:00Z" } ],
            "products": [], "suppliers": [], "purchases": [], "batches": [], "stockMovements": [],
            "dispensings": [], "sales": [], "refunds": [],
            "audit": []
        })
    }

    fn sample_pharmacy() -> Value {
        json!({
            "pharmacy": { "id": "ph-1", "name": "Baan Sathorn Pharmacy", "timezone": "Asia/Bangkok", "currency": "THB", "setupComplete": true },
            "customers": [],
            "prescriptions": [],
            "products": [ { "id": "prod-1", "name": "Amoxicillin", "sku": "AMX-250", "version": 1 } ],
            "suppliers": [],
            "purchases": [],
            "batches": [ { "id": "batch-1", "productId": "prod-1", "batchNumber": "L1", "version": 1 } ],
            "stockMovements": [ { "id": "move-1", "productId": "prod-1", "batchId": "batch-1", "type": "purchase_received", "quantityDelta": 10, "sourceType": "purchase", "sourceId": "pur-1", "version": 1 } ],
            "dispensings": [],
            "sales": [ { "id": "sale-1", "number": "SL-2026-0001", "kind": "retail", "lines": [], "discountMinor": 0, "totalMinor": 900, "status": "paid", "payments": [ { "id": "pay-1", "method": "cash", "amountMinor": 900, "paidAt": "2026-12-07T09:00:00Z", "status": "confirmed" } ], "createdAt": "2026-12-07T09:00:00Z", "version": 1 } ],
            "refunds": [],
            "audit": []
        })
    }

    const JPEG_BYTES: &[u8] = b"jpegbytes";

    fn photo_fixture(dir: &Path) -> PhotoStore {
        let store = photos::init(dir).expect("photo store");
        photos::write_bytes(&store, "att-1.jpg", JPEG_BYTES).expect("photo file");
        store
    }

    #[test]
    fn create_inspect_and_verify_hashes() {
        let dir = tempfile::tempdir().unwrap();
        let store = photo_fixture(dir.path());
        let backup_path = dir.path().join("vetcare-backup.zip");
        let manifest = create(&sample_state(), &store, &backup_path).expect("create");
        assert_eq!(manifest.format, FORMAT);
        assert_eq!(manifest.version, LEGACY_FORMAT_VERSION);
        assert!(manifest.pharmacy_sha256.is_none());
        assert!(manifest.pharmacy_counts.is_none());
        assert_eq!(manifest.entries.len(), 1);
        assert_eq!(manifest.entries[0].name, "photos/att-1.jpg");
        assert_eq!(manifest.entries[0].sha256, sha256_hex(JPEG_BYTES));

        let inspected = inspect(&backup_path).expect("inspect");
        assert_eq!(inspected.document_sha256, manifest.document_sha256);
        assert_eq!(inspected.counts["patients"], 1);
    }

    #[test]
    fn create_lists_missing_photo_files() {
        let dir = tempfile::tempdir().unwrap();
        let store = photos::init(dir.path()).expect("photo store");
        let backup_path = dir.path().join("vetcare-backup.zip");
        let manifest = create(&sample_state(), &store, &backup_path).expect("create");
        assert_eq!(manifest.missing, vec!["att-1".to_string()]);
        assert!(manifest.entries.is_empty());
    }

    #[test]
    fn create_rejects_an_invalid_document() {
        let dir = tempfile::tempdir().unwrap();
        let store = photo_fixture(dir.path());
        let mut state = sample_state();
        state.as_object_mut().unwrap().remove("visits");
        let err = create(&state, &store, &dir.path().join("x.zip"));
        assert!(
            err.is_err(),
            "a document without a required collection must be refused"
        );
    }

    #[test]
    fn create_with_pharmacy_round_trips_both_documents() {
        let dir = tempfile::tempdir().unwrap();
        let store = photo_fixture(dir.path());
        let backup_path = dir.path().join("vetcare-backup.zip");
        let pharmacy = sample_pharmacy();
        let manifest = create_with_pharmacy(&sample_state(), Some(&pharmacy), &store, &backup_path)
            .expect("create");
        assert_eq!(manifest.version, FORMAT_VERSION);
        assert_eq!(manifest.pharmacy_counts.as_ref().unwrap()["products"], 1);
        assert_eq!(manifest.pharmacy_counts.as_ref().unwrap()["sales"], 1);
        assert!(manifest.pharmacy_sha256.is_some());
        assert_eq!(manifest.pharmacy.as_ref().unwrap()["id"], "ph-1");

        let database = db::open(&dir.path().join("clinic.db")).expect("db");
        // Different current data in both documents.
        let mut current_pharmacy = sample_pharmacy();
        current_pharmacy["products"] = json!([]);
        current_pharmacy["sales"] = json!([]);
        pharmacy::state_save(&database, &current_pharmacy).unwrap();
        let mut current = sample_state();
        current["patients"] = json!([]);
        clinic::state_save(&database, &current).unwrap();

        let outcome = restore(&database, &store, &backup_path).expect("restore");
        assert!(outcome.has_pharmacy_records);
        assert_eq!(
            outcome.pharmacy_document.as_ref().unwrap()["products"][0]["sku"],
            "AMX-250"
        );
        assert_eq!(
            outcome.pharmacy_document.as_ref().unwrap()["sales"]
                .as_array()
                .unwrap()
                .len(),
            1
        );
        assert!(
            photos::read_bytes(&store, "att-1.jpg").is_ok(),
            "restored photo present"
        );

        let loaded_pharmacy = pharmacy::state_load(&database).unwrap();
        assert_eq!(loaded_pharmacy["products"][0]["sku"], "AMX-250");
        assert_eq!(
            loaded_pharmacy["stockMovements"][0]["batchId"], "batch-1",
            "stock history came back with the pharmacy document"
        );
        // The rollback kept before replacing carries both current documents.
        let rollback = outcome.rollback_path.clone().expect("rollback kept");
        let rollback_manifest = inspect(Path::new(&rollback)).expect("inspect rollback");
        assert_eq!(rollback_manifest.version, FORMAT_VERSION);
        assert_eq!(
            rollback_manifest.pharmacy_counts.as_ref().unwrap()["products"],
            0
        );
    }

    #[test]
    fn restore_of_a_clinic_only_backup_leaves_the_pharmacy_untouched() {
        let dir = tempfile::tempdir().unwrap();
        let store = photo_fixture(dir.path());
        // The committed v1 fixture: the same container the pre-pharmacy
        // builds wrote (clinic document + one photo, no pharmacy entry).
        let fixture: &[u8] =
            include_bytes!("../../../../contracts/fixtures/clinic-only-backup.zip");
        let backup_path = dir.path().join("clinic-only-backup.zip");
        fs::write(&backup_path, fixture).unwrap();

        let database = db::open(&dir.path().join("clinic.db")).expect("db");
        let current_pharmacy = sample_pharmacy();
        pharmacy::state_save(&database, &current_pharmacy).unwrap();

        let outcome = restore(&database, &store, &backup_path).expect("restore");
        assert_eq!(outcome.manifest.version, LEGACY_FORMAT_VERSION);
        assert!(!outcome.has_pharmacy_records);
        assert!(outcome.pharmacy_document.is_none());
        assert_eq!(outcome.document["patients"][0]["mrn"], "PT-2026-0001");
        assert!(
            photos::read_bytes(&store, "att-1.jpg").is_ok(),
            "fixture photo restored"
        );

        let loaded_pharmacy = pharmacy::state_load(&database).unwrap();
        assert_eq!(
            loaded_pharmacy, current_pharmacy,
            "a clinic-only backup must not touch the pharmacy document"
        );
    }

    #[test]
    fn restore_refuses_a_tampered_pharmacy_document() {
        let dir = tempfile::tempdir().unwrap();
        let store = photo_fixture(dir.path());
        let backup_path = dir.path().join("vetcare-backup.zip");
        let manifest = create_with_pharmacy(
            &sample_state(),
            Some(&sample_pharmacy()),
            &store,
            &backup_path,
        )
        .expect("create");
        let document_json = serde_json::to_string_pretty(&sample_state()).unwrap();
        let mut tampered_pharmacy = sample_pharmacy();
        tampered_pharmacy["products"][0]["sku"] = json!("HACKED-1");
        let pharmacy_json = serde_json::to_string_pretty(&tampered_pharmacy).unwrap();

        // Rebuild the container with the original manifest but different
        // pharmacy bytes: the hash in the manifest no longer matches.
        let manifest_json = serde_json::to_string_pretty(&manifest).unwrap();
        write_zip(&backup_path, |writer| {
            add_entry(writer, MANIFEST_ENTRY, manifest_json.as_bytes())?;
            add_entry(writer, DOCUMENT_ENTRY, document_json.as_bytes())?;
            add_entry(writer, PHARMACY_ENTRY, pharmacy_json.as_bytes())?;
            add_entry(writer, "photos/att-1.jpg", JPEG_BYTES)?;
            Ok(())
        })
        .unwrap();

        let database = db::open(&dir.path().join("clinic.db")).expect("db");
        let current_pharmacy = sample_pharmacy();
        pharmacy::state_save(&database, &current_pharmacy).unwrap();
        let current = sample_state();
        clinic::state_save(&database, &current).unwrap();
        let err = restore(&database, &store, &backup_path);
        assert!(
            err.is_err(),
            "a tampered pharmacy document must fail its integrity check"
        );
        assert_eq!(
            pharmacy::state_load(&database).unwrap(),
            current_pharmacy,
            "nothing is replaced when verification fails"
        );
        assert_eq!(clinic::state_load(&database).unwrap(), current);
    }

    #[test]
    fn restore_replaces_document_and_swaps_files() {
        let dir = tempfile::tempdir().unwrap();
        let store = photo_fixture(dir.path());
        let backup_path = dir.path().join("vetcare-backup.zip");
        create(&sample_state(), &store, &backup_path).expect("create");

        let database = db::open(&dir.path().join("clinic.db")).expect("db");
        // Different current data, plus a photo file the backup does not have.
        let mut current = sample_state();
        current["patients"] = json!([]);
        current["attachments"] = json!([]);
        clinic::state_save(&database, &current).unwrap();
        photos::write_bytes(&store, "att-old.jpg", b"old").unwrap();

        let outcome = restore(&database, &store, &backup_path).expect("restore");
        assert_eq!(outcome.document["patients"][0]["mrn"], "PT-2026-0001");
        assert!(
            !outcome.has_pharmacy_records,
            "a v1 backup carries no pharmacy records"
        );
        assert!(
            outcome.rollback_path.is_some(),
            "current data must be kept as a rollback backup"
        );
        assert!(
            photos::read_bytes(&store, "att-1.jpg").is_ok(),
            "restored photo present"
        );
        assert!(
            photos::read_bytes(&store, "att-old.jpg").is_err(),
            "unreferenced photo pruned"
        );

        let loaded = clinic::state_load(&database).unwrap();
        assert_eq!(loaded["attachments"][0]["storageKey"], "att-1.jpg");
        assert_eq!(loaded["attachments"][0]["storage"], "local-file");
    }

    #[test]
    fn restore_refuses_a_truncated_backup() {
        let dir = tempfile::tempdir().unwrap();
        let store = photo_fixture(dir.path());
        let backup_path = dir.path().join("vetcare-backup.zip");
        create(&sample_state(), &store, &backup_path).expect("create");
        let bytes = fs::read(&backup_path).unwrap();
        fs::write(&backup_path, &bytes[..bytes.len() / 2]).unwrap();

        let database = db::open(&dir.path().join("clinic.db")).expect("db");
        let err = restore(&database, &store, &backup_path);
        assert!(err.is_err(), "a truncated backup must be refused");
    }

    #[test]
    fn restore_refuses_a_tampered_photo() {
        let dir = tempfile::tempdir().unwrap();
        let store = photo_fixture(dir.path());
        let backup_path = dir.path().join("vetcare-backup.zip");
        let manifest = create(&sample_state(), &store, &backup_path).expect("create");
        let document_json = serde_json::to_string_pretty(&sample_state()).unwrap();

        // Rebuild the container with the original manifest but different
        // photo bytes: the hash in the manifest no longer matches.
        let manifest_json = serde_json::to_string_pretty(&manifest).unwrap();
        write_zip(&backup_path, |writer| {
            add_entry(writer, MANIFEST_ENTRY, manifest_json.as_bytes())?;
            add_entry(writer, DOCUMENT_ENTRY, document_json.as_bytes())?;
            add_entry(writer, "photos/att-1.jpg", b"tampered")?;
            Ok(())
        })
        .unwrap();

        let database = db::open(&dir.path().join("clinic.db")).expect("db");
        let err = restore(&database, &store, &backup_path);
        assert!(
            err.is_err(),
            "a tampered photo must fail its integrity check"
        );
    }

    #[test]
    fn restore_refuses_a_newer_app_version() {
        let dir = tempfile::tempdir().unwrap();
        let store = photo_fixture(dir.path());
        let backup_path = dir.path().join("vetcare-backup.zip");
        let manifest = create(&sample_state(), &store, &backup_path).expect("create");
        let document_json = serde_json::to_string_pretty(&sample_state()).unwrap();

        let mut newer = manifest.clone();
        newer.app_version = "99.0.0".to_string();
        let manifest_json = serde_json::to_string_pretty(&newer).unwrap();
        write_zip(&backup_path, |writer| {
            add_entry(writer, MANIFEST_ENTRY, manifest_json.as_bytes())?;
            add_entry(writer, DOCUMENT_ENTRY, document_json.as_bytes())?;
            Ok(())
        })
        .unwrap();

        let database = db::open(&dir.path().join("clinic.db")).expect("db");
        let err = restore(&database, &store, &backup_path);
        assert!(err.is_err(), "a newer backup must be refused");
    }

    #[test]
    fn restore_from_a_web_backup_rewrites_storage() {
        let dir = tempfile::tempdir().unwrap();
        let store = photos::init(dir.path()).expect("photo store");
        let backup_path = dir.path().join("web-backup.zip");
        // A browser backup stores bytes under photos/<id>.<ext> with storage
        // local-idb and no storageKey.
        let mut state = sample_state();
        state["attachments"][0]["storage"] = json!("local-idb");
        state["attachments"][0]
            .as_object_mut()
            .unwrap()
            .remove("storageKey");
        // Build the container the way the web build does: local-idb entries
        // are not exported by the Rust creator, so simulate one directly.
        let document_json = serde_json::to_string_pretty(&state).unwrap();
        let document_sha256 = sha256_hex(document_json.as_bytes());
        let pharmacy = sample_pharmacy();
        let pharmacy_json = serde_json::to_string_pretty(&pharmacy).unwrap();
        let pharmacy_sha256 = sha256_hex(pharmacy_json.as_bytes());
        let manifest = BackupManifest {
            format: FORMAT.to_string(),
            version: FORMAT_VERSION,
            created_at: db::utc_now(),
            app_version: app_version().to_string(),
            clinic: json!({ "id": "clinic-01", "name": "Baan Sathorn Animal Clinic" }),
            counts: counts_of(&state),
            pharmacy: Some(json!({ "id": "ph-1", "name": "Baan Sathorn Pharmacy" })),
            pharmacy_counts: Some(counts_of(&pharmacy)),
            document_sha256,
            pharmacy_sha256: Some(pharmacy_sha256),
            entries: vec![BackupEntry {
                name: "photos/att-1.jpg".to_string(),
                bytes: JPEG_BYTES.len() as u64,
                sha256: sha256_hex(JPEG_BYTES),
            }],
            missing: vec![],
        };
        let manifest_json = serde_json::to_string_pretty(&manifest).unwrap();
        write_zip(&backup_path, |writer| {
            add_entry(writer, MANIFEST_ENTRY, manifest_json.as_bytes())?;
            add_entry(writer, DOCUMENT_ENTRY, document_json.as_bytes())?;
            add_entry(writer, PHARMACY_ENTRY, pharmacy_json.as_bytes())?;
            add_entry(writer, "photos/att-1.jpg", JPEG_BYTES)?;
            Ok(())
        })
        .expect("write web-style backup");

        let database = db::open(&dir.path().join("clinic.db")).expect("db");
        let outcome = restore(&database, &store, &backup_path).expect("restore");
        assert_eq!(outcome.document["attachments"][0]["storage"], "local-file");
        assert_eq!(
            outcome.document["attachments"][0]["storageKey"],
            "att-1.jpg"
        );
        assert!(photos::read_bytes(&store, "att-1.jpg").is_ok());
        assert!(outcome.has_pharmacy_records);
        assert_eq!(pharmacy::state_load(&database).unwrap(), pharmacy);
    }

    #[test]
    fn daily_snapshot_is_taken_once_and_pruned() {
        let dir = tempfile::tempdir().unwrap();
        let store = photo_fixture(dir.path());
        let database = db::open(&dir.path().join("clinic.db")).expect("db");
        clinic::state_save(&database, &sample_state()).unwrap();
        pharmacy::state_save(&database, &sample_pharmacy()).unwrap();

        let first = create_daily_snapshot(&database, &store).expect("snapshot");
        assert!(first.is_some(), "first snapshot of the day is taken");
        let second = create_daily_snapshot(&database, &store).expect("snapshot");
        assert!(second.is_none(), "the same day does not snapshot again");

        let listed = list_snapshots(&store).expect("list");
        assert_eq!(listed.len(), 1);
        assert!(listed[0].file.starts_with("snapshot-"));
        assert_eq!(listed[0].manifest.version, FORMAT_VERSION);
        assert!(listed[0].manifest.pharmacy_sha256.is_some());
        assert_eq!(
            listed[0].manifest.pharmacy_counts.as_ref().unwrap()["products"],
            1
        );
        assert_eq!(
            listed[0].manifest.pharmacy_counts.as_ref().unwrap()["sales"],
            1
        );
        let path = first.expect("snapshot path");
        let inspected = inspect(&path).expect("inspect snapshot");
        assert_eq!(inspected.pharmacy.as_ref().unwrap()["id"], "ph-1");
    }

    #[test]
    fn daily_snapshot_restores_both_documents() {
        let dir = tempfile::tempdir().unwrap();
        let store = photo_fixture(dir.path());
        let database = db::open(&dir.path().join("clinic.db")).expect("db");
        clinic::state_save(&database, &sample_state()).unwrap();
        pharmacy::state_save(&database, &sample_pharmacy()).unwrap();

        let snapshot = create_daily_snapshot(&database, &store)
            .expect("snapshot")
            .expect("first snapshot of the day is taken");

        let mut current = sample_state();
        current["patients"] = json!([]);
        clinic::state_save(&database, &current).unwrap();
        let mut current_pharmacy = sample_pharmacy();
        current_pharmacy["products"] = json!([]);
        current_pharmacy["sales"] = json!([]);
        pharmacy::state_save(&database, &current_pharmacy).unwrap();

        let outcome = restore(&database, &store, &snapshot).expect("restore snapshot");
        assert!(outcome.has_pharmacy_records);
        assert_eq!(outcome.document["patients"][0]["mrn"], "PT-2026-0001");
        assert_eq!(
            outcome.pharmacy_document.as_ref().unwrap()["products"][0]["sku"],
            "AMX-250"
        );
        assert_eq!(clinic::state_load(&database).unwrap(), sample_state());
        assert_eq!(
            pharmacy::state_load(&database).unwrap(),
            sample_pharmacy(),
            "restoring a new snapshot restores the pharmacy document"
        );
    }

    #[test]
    fn older_clinic_only_snapshot_leaves_the_pharmacy_untouched() {
        let dir = tempfile::tempdir().unwrap();
        let store = photo_fixture(dir.path());
        let database = db::open(&dir.path().join("clinic.db")).expect("db");
        let current_pharmacy = sample_pharmacy();
        pharmacy::state_save(&database, &current_pharmacy).unwrap();

        let fixture: &[u8] =
            include_bytes!("../../../../contracts/fixtures/clinic-only-backup.zip");
        let dir = snapshot_dir(&store);
        fs::create_dir_all(&dir).unwrap();
        let snapshot = dir.join("snapshot-2026-01-01.zip");
        fs::write(&snapshot, fixture).unwrap();

        let listed = list_snapshots(&store).expect("list");
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].manifest.version, LEGACY_FORMAT_VERSION);
        assert!(listed[0].manifest.pharmacy_counts.is_none());

        let outcome = restore(&database, &store, &snapshot).expect("restore snapshot");
        assert!(!outcome.has_pharmacy_records);
        assert!(outcome.pharmacy_document.is_none());
        assert_eq!(outcome.document["patients"][0]["mrn"], "PT-2026-0001");
        assert_eq!(
            pharmacy::state_load(&database).unwrap(),
            current_pharmacy,
            "an older clinic-only snapshot leaves the pharmacy untouched"
        );
    }

    #[test]
    fn daily_snapshot_keeps_only_the_last_seven() {
        let dir = tempfile::tempdir().unwrap();
        let store = photo_fixture(dir.path());
        let database = db::open(&dir.path().join("clinic.db")).expect("db");
        clinic::state_save(&database, &sample_state()).unwrap();
        pharmacy::state_save(&database, &sample_pharmacy()).unwrap();

        let dir_path = snapshot_dir(&store);
        fs::create_dir_all(&dir_path).unwrap();
        for day in 1..=7 {
            let older = dir_path.join(format!("snapshot-2020-01-0{day}.zip"));
            create(&sample_state(), &store, &older).expect("older snapshot");
        }

        let snapshot = create_daily_snapshot(&database, &store)
            .expect("snapshot")
            .expect("first snapshot of the day is taken");
        let listed = list_snapshots(&store).expect("list");
        assert_eq!(listed.len(), SNAPSHOT_KEEP);
        assert!(
            !dir_path.join("snapshot-2020-01-01.zip").exists(),
            "the oldest snapshot is pruned"
        );
        assert!(
            dir_path.join("snapshot-2020-01-02.zip").exists(),
            "the next-oldest snapshot is kept"
        );
        assert!(snapshot.exists(), "today's snapshot is kept");
        assert_eq!(
            listed[0].manifest.version, FORMAT_VERSION,
            "the newest snapshot is the v2 container with the pharmacy document"
        );
    }

    #[test]
    fn daily_snapshot_skips_an_empty_document() {
        let dir = tempfile::tempdir().unwrap();
        let store = photo_fixture(dir.path());
        let database = db::open(&dir.path().join("clinic.db")).expect("db");
        let snapshot = create_daily_snapshot(&database, &store).expect("snapshot");
        assert!(snapshot.is_none(), "nothing saved yet means no snapshot");
    }

    #[test]
    fn daily_snapshot_backfills_a_legacy_document() {
        let dir = tempfile::tempdir().unwrap();
        let store = photo_fixture(dir.path());
        let database = db::open(&dir.path().join("clinic.db")).expect("db");
        // An old build saved a document before `visits` existed: write it raw,
        // exactly as that build would have.
        let mut legacy = sample_state();
        legacy.as_object_mut().unwrap().remove("visits");
        {
            let conn = database.conn.lock().unwrap();
            conn.execute(
                "INSERT INTO clinic_state (id, content, updated_at) VALUES (1, ?1, ?2)",
                rusqlite::params![
                    serde_json::to_string(&legacy).unwrap(),
                    "2026-01-01T00:00:00Z"
                ],
            )
            .unwrap();
        }
        let snapshot = create_daily_snapshot(&database, &store).expect("snapshot");
        assert!(
            snapshot.is_some(),
            "a clinic upgrading from an old build still gets a safety snapshot"
        );
        let inspected = inspect(&snapshot.expect("snapshot path")).expect("inspect");
        assert_eq!(inspected.version, LEGACY_FORMAT_VERSION);
        assert!(inspected.pharmacy_counts.is_none());
    }
}
