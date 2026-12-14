//! VetCare native bridge (ADR-0034): the surface the native apps call —
//! Android (JNI, `com.vetcare.core.NativeBridge`), iOS & macOS
//! (XCFramework + Swift wrapper), Windows (`vetcare_ffi.dll` + P/Invoke).
//! Linux links the crates directly and does not use this ABI.
//!
//! One generic entry point drives the opened [`Engine`]:
//! `vetcare_engine_call(handle, method, payloadJson) -> String` where the
//! reply is always JSON: `{"ok":true,"value":…}` or
//! `{"ok":false,"error":"…","code":"…"}` (stable codes from
//! `vetcare_domain::DomainError`). Methods: `loadClinic`, `loadPharmacy`,
//! `savePhoto`, `loadPhoto`, `deletePhoto`, `missingPhotos`,
//! `databaseStatus`, `backupCreate`, `backupInspect`, `backupRestore`,
//! `snapshots`, `validateClinic`, `validatePharmacy`, `nextMrn`,
//! `newClinicDocument`, `newPharmacyDocument`, `canTransition`,
//! `hasClash`, `batchQuantity`, `allocateFefo`, `parseCsv`, `applyClinicAction` / `applyPharmacyAction` (core-applied
//! intents — see `vetcare_domain::actions`), `syncConfigure`,
//! `syncRegister`, `syncPush`, `syncPull`, `syncState` (engine-owned sync
//! state), and read projections `searchPatients`,
//! `patientMedicalRecord`, `dayBoard`, `pharmacyOverview`,
//! `lowStockProducts`. There is deliberately no raw document-save method:
//! every mutation goes through an action.
//!
//! Ownership: every `*mut c_char` returned here is yours — release it
//! with [`vetcare_free_string`]. Inputs are borrowed C strings and must
//! outlive the call.

use std::ffi::{CStr, CString, c_char};
use std::path::{Path, PathBuf};

use serde::Serialize;
use serde_json::{Value, json};
use vetcare_storage::{engine::Engine, sync::SyncConfig};

const VERSION: &[u8] = b"0.6.0\0";
const VERSION_STR: &str = "0.6.0";

fn into_c_string(text: String) -> *mut c_char {
    CString::new(text)
        .unwrap_or_else(|_| CString::new("internal error").expect("static string"))
        .into_raw()
}

fn ok<T: Serialize>(value: T) -> Value {
    json!({ "ok": true, "value": serde_json::to_value(value).unwrap_or(Value::Null) })
}

fn err(message: impl Into<String>) -> Value {
    let message = message.into();
    json!({ "ok": false, "error": message, "code": code_for(&message) })
}

/// Stable machine-readable codes alongside the human message, so shells
/// branch on `code` instead of parsing text. Prefix conventions from the
/// domain/storage layers (`"<code>: …"`) are recognized first.
fn code_for(message: &str) -> &'static str {
    let prefix = message.split(':').next().unwrap_or("");
    match prefix {
        "appointment_clash" => return "appointment_clash",
        "invalid_transition" => return "invalid_transition",
        "invalid_request" => return "invalid_request",
        "not_found" => return "not_found",
        "no_clinic_document" => return "no_clinic_document",
        "unknown_action" => return "unknown_action",
        "unknown method" => return "unknown_method",
        _ => {}
    }
    if message.contains("version_conflict") {
        "version_conflict"
    } else if message.contains("device_revoked") {
        "device_revoked"
    } else if message.contains("insufficient stock") {
        "insufficient_stock"
    } else if message.contains("is required") || message.contains("must be an array") {
        "invalid_document"
    } else if message.contains("sync") {
        "sync_failed"
    } else {
        "internal_error"
    }
}

fn from_result<T: Serialize>(result: Result<T, String>) -> Value {
    match result {
        Ok(value) => ok(value),
        Err(error) => err(error),
    }
}

/// Typed-domain-error variant: the reply code comes straight from the
/// `DomainError` enum (no string-prefix classification).
fn from_result_domain<T: Serialize>(result: vetcare_domain::DomainResult<T>) -> Value {
    match result {
        Ok(value) => ok(value),
        Err(error) => json!({
            "ok": false,
            "error": error.to_string(),
            "code": error.code(),
        }),
    }
}

fn str_field<'a>(payload: &'a Value, key: &str) -> Result<&'a str, String> {
    payload
        .get(key)
        .and_then(Value::as_str)
        .ok_or_else(|| format!("payload.{key} is required"))
}

fn doc_field<'a>(payload: &'a Value, key: &str) -> Result<&'a Value, String> {
    payload
        .get(key)
        .ok_or_else(|| format!("payload.{key} is required"))
}

/// Dispatches one method against the engine. Pure glue over
/// `vetcare-storage` + `vetcare-domain` — host-testable without a JVM or
/// an FFI runtime, which is how the test suite exercises it.
pub fn dispatch(engine: &Engine, method: &str, payload: &Value) -> Value {
    // Panic guard at the boundary: a panic inside the core must surface
    // as an error reply, never abort the host app.
    match std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        dispatch_inner(engine, method, payload)
    })) {
        Ok(value) => value,
        Err(_) => err("internal_error: core panicked while handling the call"),
    }
}

fn dispatch_inner(engine: &Engine, method: &str, payload: &Value) -> Value {
    match method {
        "loadClinic" => from_result_domain(
            engine
                .load_clinic_document()
                .map(|document| json!({ "document": document }))
                .map_err(vetcare_domain::DomainError::Storage),
        ),
        "loadPharmacy" => from_result_domain(
            engine
                .load_pharmacy_document()
                .map(|document| json!({ "document": document }))
                .map_err(vetcare_domain::DomainError::Storage),
        ),
        "savePhoto" => from_result((|| {
            engine.save_photo(str_field(payload, "id")?, str_field(payload, "dataUrl")?)
        })()),
        "loadPhoto" => {
            from_result(str_field(payload, "key").and_then(|key| engine.load_photo(key)))
        }
        "deletePhoto" => from_result(
            str_field(payload, "key")
                .and_then(|key| engine.delete_photo(key).map(|()| json!(true))),
        ),
        "missingPhotos" => match doc_field(payload, "document") {
            Ok(document) => ok(engine.missing_photos(document)),
            Err(error) => err(error),
        },
        "databaseStatus" => ok(engine.database_status()),
        "backupCreate" => from_result((|| {
            let document = doc_field(payload, "document")?;
            let path = PathBuf::from(str_field(payload, "path")?);
            engine.backup_create(document, &path)
        })()),
        "backupInspect" => from_result(
            str_field(payload, "path").and_then(|path| engine.backup_inspect(&PathBuf::from(path))),
        ),
        "backupRestore" => from_result(
            str_field(payload, "path").and_then(|path| engine.backup_restore(&PathBuf::from(path))),
        ),
        "snapshots" => from_result(engine.snapshots()),
        "validateClinic" => match doc_field(payload, "document") {
            Ok(document) => from_result(
                vetcare_domain::validate_clinic_document(document).map(|()| json!(true)),
            ),
            Err(error) => err(error),
        },
        "validatePharmacy" => match doc_field(payload, "document") {
            Ok(document) => from_result(
                vetcare_domain::validate_pharmacy_document(document).map(|()| json!(true)),
            ),
            Err(error) => err(error),
        },
        "nextMrn" => {
            let year = payload.get("year").and_then(Value::as_i64).unwrap_or(0);
            let year = if year == 0 {
                chrono::Utc::now()
                    .format("%Y")
                    .to_string()
                    .parse::<i32>()
                    .unwrap_or(2026)
            } else {
                year as i32
            };
            let mrns: Vec<String> = payload
                .get("document")
                .and_then(|doc| doc.get("patients"))
                .and_then(Value::as_array)
                .map(|patients| {
                    patients
                        .iter()
                        .filter_map(|p| p.get("mrn").and_then(Value::as_str).map(str::to_string))
                        .collect()
                })
                .unwrap_or_default();
            ok(vetcare_domain::next_mrn(
                mrns.iter().map(String::as_str),
                year,
            ))
        }
        "newClinicDocument" => from_result((|| {
            Ok(vetcare_domain::new_clinic_document(
                str_field(payload, "id")?,
                str_field(payload, "name")?,
                str_field(payload, "timezone")?,
            ))
        })()),
        "newPharmacyDocument" => from_result((|| {
            Ok(vetcare_domain::new_pharmacy_document(
                str_field(payload, "id")?,
                str_field(payload, "name")?,
                str_field(payload, "timezone")?,
            ))
        })()),
        "canTransition" => from_result((|| {
            Ok(json!(vetcare_domain::can_transition_appointment(
                str_field(payload, "from")?,
                str_field(payload, "to")?
            )))
        })()),
        "hasClash" => from_result((|| {
            Ok(json!(vetcare_domain::has_appointment_clash(
                doc_field(payload, "document")?,
                str_field(payload, "vetName")?,
                str_field(payload, "startsAt")?,
                payload
                    .get("durationMin")
                    .and_then(Value::as_i64)
                    .unwrap_or(30),
                payload.get("excludeId").and_then(Value::as_str),
            )?))
        })()),
        "batchQuantity" => from_result((|| {
            Ok(json!(vetcare_domain::batch_quantity(
                doc_field(payload, "document")?,
                str_field(payload, "batchId")?
            )))
        })()),
        "allocateFefo" => from_result_domain((|| {
            let quantity = payload
                .get("quantity")
                .and_then(Value::as_f64)
                .ok_or_else(|| "payload.quantity is required".to_string())?;
            // Expiry is judged against the caller's `today` when sent,
            // else the current date — expired batches are never allocated.
            let today = payload
                .get("today")
                .and_then(Value::as_str)
                .map(str::to_string)
                .unwrap_or_else(|| chrono::Utc::now().format("%Y-%m-%d").to_string());
            vetcare_domain::allocate_fefo(
                doc_field(payload, "document")?,
                str_field(payload, "productId")?,
                quantity,
                &today,
            )
        })()),
        "applyPharmacyAction" => from_result_domain(engine.apply_pharmacy_action(match doc_field(
            payload, "action",
        ) {
            Ok(action) => action,
            Err(error) => return err(error),
        })),
        "parseCsv" => from_result_domain((|| {
            vetcare_domain::import::parse_csv_rows(str_field(payload, "text")?)
        })()),
        "applyClinicAction" => from_result_domain(engine.apply_clinic_action(
            match doc_field(payload, "action") {
                Ok(action) => action,
                Err(error) => return err(error),
            },
        )),
        "syncConfigure" => from_result_domain((|| {
            let config = payload.get("config").ok_or_else(|| {
                vetcare_domain::DomainError::InvalidRequest("config is required".to_string())
            })?;
            engine.sync_configure(SyncConfig {
                base_url: str_field(config, "baseUrl")?.to_string(),
                token: str_field(config, "token")?.to_string(),
                clinic_id: str_field(config, "clinicId")?.to_string(),
                device_id: str_field(config, "deviceId")?.to_string(),
                device_name: str_field(config, "deviceName")?.to_string(),
            })?;
            Ok(json!(true))
        })()),
        "syncRegister" => from_result_domain(engine.sync_register()),
        "syncPush" => from_result_domain(engine.sync_push()),
        "syncPull" => {
            let force = payload
                .get("force")
                .and_then(Value::as_bool)
                .unwrap_or(false);
            from_result_domain(engine.sync_pull(force))
        }
        "syncState" => ok(engine.sync_state()),
        "syncResolveKeepLocal" => from_result_domain(engine.sync_resolve_keep_local()),
        "searchPatients" => {
            let query = payload.get("query").and_then(Value::as_str).unwrap_or("");
            from_result_domain(engine.search_patients(query))
        }
        "patientMedicalRecord" => from_result_domain((|| {
            engine.patient_medical_record(str_field(payload, "patientId")?)
        })()),
        "dayBoard" => from_result_domain((|| engine.day_board(str_field(payload, "date")?))()),
        "pharmacyOverview" => from_result_domain(engine.pharmacy_overview()),
        "lowStockProducts" => from_result_domain(engine.low_stock_products()),
        other => err(format!("unknown method: {other}")),
    }
}

/// Core version handshake: native shells compare this against the version
/// they were built against before calling anything else. The returned
/// pointer is static — do not free it.
#[unsafe(no_mangle)]
pub extern "C" fn vetcare_version() -> *const c_char {
    VERSION.as_ptr().cast()
}

/// Validates a clinic document's JSON text against the shared guard.
/// Returns null when valid, otherwise an owned error message (free with
/// [`vetcare_free_string`]).
#[unsafe(no_mangle)]
#[allow(clippy::not_unsafe_ptr_arg_deref)] // C ABI: the caller guarantees a valid NUL-terminated string (see module docs).
pub extern "C" fn vetcare_validate_clinic_document(json: *const c_char) -> *mut c_char {
    if json.is_null() {
        return into_c_string("document JSON is required".to_string());
    }
    let text = match unsafe { CStr::from_ptr(json) }.to_str() {
        Ok(text) => text,
        Err(_) => return into_c_string("document JSON is not valid UTF-8".to_string()),
    };
    let document: Value = match serde_json::from_str(text) {
        Ok(document) => document,
        Err(error) => {
            return into_c_string(format!("document must be valid JSON: {error}"));
        }
    };
    match vetcare_domain::validate_clinic_document(&document) {
        Ok(()) => std::ptr::null_mut(),
        Err(error) => into_c_string(error),
    }
}

/// Opens the local store under `data_dir` and returns an opaque engine
/// handle (null on failure). Pair with [`vetcare_engine_call`]; release
/// it with [`vetcare_engine_close`].
#[unsafe(no_mangle)]
#[allow(clippy::not_unsafe_ptr_arg_deref)] // C ABI: the caller guarantees a valid NUL-terminated string (see module docs).
pub extern "C" fn vetcare_engine_open(data_dir: *const c_char) -> *mut Engine {
    if data_dir.is_null() {
        return std::ptr::null_mut();
    }
    let dir = match unsafe { CStr::from_ptr(data_dir) }.to_str() {
        Ok(dir) => dir,
        Err(_) => return std::ptr::null_mut(),
    };
    match std::panic::catch_unwind(|| Engine::open(&PathBuf::from(dir))) {
        Ok(Ok(engine)) => Box::into_raw(Box::new(engine)),
        _ => std::ptr::null_mut(),
    }
}

/// Releases an engine handle from [`vetcare_engine_open`]. Null is a no-op.
#[unsafe(no_mangle)]
#[allow(clippy::not_unsafe_ptr_arg_deref)] // C ABI: handles originate from vetcare_engine_open (see module docs).
pub extern "C" fn vetcare_engine_close(handle: *mut Engine) {
    if handle.is_null() {
        return;
    }
    // SAFETY: `handle` came from vetcare_engine_open and is closed once.
    unsafe {
        drop(Box::from_raw(handle));
    }
}

/// Calls one [`dispatch`] method on an engine handle with a JSON payload;
/// returns the JSON reply (free with [`vetcare_free_string`]).
#[unsafe(no_mangle)]
#[allow(clippy::not_unsafe_ptr_arg_deref)] // C ABI: the caller guarantees valid pointers/handles (see module docs).
pub extern "C" fn vetcare_engine_call(
    handle: *mut Engine,
    method: *const c_char,
    payload_json: *const c_char,
) -> *mut c_char {
    if handle.is_null() || method.is_null() {
        return into_c_string(err("engine handle and method are required").to_string());
    }
    // SAFETY: caller guarantees NUL-terminated strings and a live handle.
    let method = match unsafe { CStr::from_ptr(method) }.to_str() {
        Ok(method) => method,
        Err(_) => return into_c_string(err("method is not valid UTF-8").to_string()),
    };
    let payload_text = if payload_json.is_null() {
        "{}"
    } else {
        match unsafe { CStr::from_ptr(payload_json) }.to_str() {
            Ok(text) => text,
            Err(_) => return into_c_string(err("payload is not valid UTF-8").to_string()),
        }
    };
    let payload: Value = match serde_json::from_str(payload_text) {
        Ok(payload) => payload,
        Err(error) => {
            return into_c_string(err(format!("payload must be valid JSON: {error}")).to_string());
        }
    };
    let engine = unsafe { &*handle };
    into_c_string(dispatch(engine, method, &payload).to_string())
}

/// Releases a string returned by this ABI. Null is a no-op. Never call
/// this on [`vetcare_version`]'s static pointer.
#[unsafe(no_mangle)]
#[allow(clippy::not_unsafe_ptr_arg_deref)] // C ABI: the caller passes only strings this ABI returned (see module docs).
pub extern "C" fn vetcare_free_string(text: *mut c_char) {
    if text.is_null() {
        return;
    }
    // SAFETY: `text` came from `into_c_string` above (a CString we leaked
    // into raw) and has not been freed yet — the caller contract above.
    unsafe {
        drop(CString::from_raw(text));
    }
}

// ---------------------------------------------------------------------------
// UniFFI typed surface (Milestone 3): generated Kotlin/Swift bindings
// replace the hand-written JNI/Swift wrappers. The C ABI above remains
// for Windows (P/Invoke) until bindgen-cs joins the toolchain; both
// seams drive the same `dispatch`/engine logic.

uniffi::setup_scaffolding!("vetcare_ffi");

#[derive(Debug, thiserror::Error, uniffi::Error)]
pub enum CoreError {
    // Field is `msg`, not `message`: Kotlin's generated exception would
    // otherwise collide with Throwable.message.
    #[error("{code}: {msg}")]
    Shell { code: String, msg: String },
}

impl From<vetcare_domain::DomainError> for CoreError {
    fn from(error: vetcare_domain::DomainError) -> Self {
        CoreError::Shell {
            code: error.code().to_string(),
            msg: error.message(),
        }
    }
}

impl From<String> for CoreError {
    fn from(message: String) -> Self {
        CoreError::Shell {
            code: "internal_error".to_string(),
            msg: message,
        }
    }
}

fn core_err(code: &str, message: impl Into<String>) -> CoreError {
    CoreError::Shell {
        code: code.to_string(),
        msg: message.into(),
    }
}

fn parse_payload_json(text: &str) -> Result<Value, CoreError> {
    serde_json::from_str(text).map_err(|e| {
        core_err(
            "invalid_request",
            format!("payload must be valid JSON: {e}"),
        )
    })
}

/// Shells register this to hear about state changes the core makes on
/// their behalf (actions, sync pulls, restores) — TDLib-style updates
/// instead of polling after every call.
#[uniffi::export(callback_interface)]
pub trait StateListener: Send + Sync {
    fn on_state_changed(&self, clinic_json: String, pharmacy_json: String);
}

#[derive(uniffi::Object)]
pub struct UniEngine {
    inner: Engine,
    listener: std::sync::Mutex<Option<std::sync::Arc<dyn StateListener>>>,
}

#[uniffi::export]
impl UniEngine {
    #[uniffi::constructor]
    pub fn new(data_dir: String) -> Result<std::sync::Arc<Self>, CoreError> {
        Engine::open(Path::new(&data_dir))
            .map(|inner| {
                std::sync::Arc::new(Self {
                    inner,
                    listener: std::sync::Mutex::new(None),
                })
            })
            .map_err(|message| core_err("storage_error", message))
    }

    pub fn set_listener(&self, listener: Option<Box<dyn StateListener>>) {
        if let Ok(mut guard) = self.listener.lock() {
            *guard = listener.map(std::sync::Arc::from);
        }
    }

    fn notify_listener(&self) {
        let listener = match self.listener.lock() {
            Ok(guard) => guard.clone(),
            Err(_) => None,
        };
        let Some(listener) = listener else { return };
        let clinic_json = self
            .inner
            .load_clinic_document()
            .ok()
            .flatten()
            .map(|doc| doc.to_string())
            .unwrap_or_default();
        let pharmacy_json = self
            .inner
            .load_pharmacy_document()
            .ok()
            .flatten()
            .map(|doc| doc.to_string())
            .unwrap_or_default();
        listener.on_state_changed(clinic_json, pharmacy_json);
    }

    pub fn load_clinic_json(&self) -> Result<Option<String>, CoreError> {
        self.inner
            .load_clinic_document()
            .map(|doc| doc.map(|d| d.to_string()))
            .map_err(|e| core_err("storage_error", e))
    }

    pub fn load_pharmacy_json(&self) -> Result<Option<String>, CoreError> {
        self.inner
            .load_pharmacy_document()
            .map(|doc| doc.map(|d| d.to_string()))
            .map_err(|e| core_err("storage_error", e))
    }

    pub fn apply_clinic_action(&self, action_json: String) -> Result<String, CoreError> {
        let action = parse_payload_json(&action_json)?;
        let applied = self.inner.apply_clinic_action(&action)?;
        self.notify_listener();
        Ok(applied.to_string())
    }

    pub fn apply_pharmacy_action(&self, action_json: String) -> Result<String, CoreError> {
        let action = parse_payload_json(&action_json)?;
        let applied = self.inner.apply_pharmacy_action(&action)?;
        self.notify_listener();
        Ok(applied.to_string())
    }

    pub fn search_patients(&self, query: String) -> Result<String, CoreError> {
        Ok(serde_json::to_string(&self.inner.search_patients(&query)?).unwrap_or_default())
    }

    pub fn patient_medical_record(&self, patient_id: String) -> Result<String, CoreError> {
        Ok(self.inner.patient_medical_record(&patient_id)?.to_string())
    }

    pub fn day_board(&self, date: String) -> Result<String, CoreError> {
        Ok(self.inner.day_board(&date)?.to_string())
    }

    pub fn pharmacy_overview(&self) -> Result<String, CoreError> {
        Ok(serde_json::to_string(&self.inner.pharmacy_overview()?).unwrap_or_default())
    }

    pub fn low_stock_products(&self) -> Result<String, CoreError> {
        Ok(serde_json::to_string(&self.inner.low_stock_products()?).unwrap_or_default())
    }

    pub fn sync_configure(&self, config_json: String) -> Result<(), CoreError> {
        let config = parse_payload_json(&config_json)?;
        let field = |key: &str| -> Result<String, CoreError> {
            config
                .get(key)
                .and_then(Value::as_str)
                .map(str::to_string)
                .ok_or_else(|| core_err("invalid_request", format!("config.{key} is required")))
        };
        self.inner.sync_configure(SyncConfig {
            base_url: field("baseUrl")?,
            token: field("token")?,
            clinic_id: field("clinicId")?,
            device_id: field("deviceId")?,
            device_name: field("deviceName")?,
        })?;
        Ok(())
    }

    pub fn sync_register(&self) -> Result<String, CoreError> {
        Ok(self.inner.sync_register()?.to_string())
    }

    pub fn sync_push(&self) -> Result<String, CoreError> {
        Ok(self.inner.sync_push()?.to_string())
    }

    pub fn sync_pull(&self, force: bool) -> Result<String, CoreError> {
        let applied = self.inner.sync_pull(force)?;
        self.notify_listener();
        Ok(applied.to_string())
    }

    pub fn sync_state(&self) -> String {
        self.inner.sync_state().to_string()
    }

    /// Rebases the next push on the recorded conflict's server version
    /// (the conflict banner's "keep this device's version"); pair with a
    /// following `sync_push` to overwrite the server copy deliberately.
    pub fn sync_resolve_keep_local(&self) -> Result<String, CoreError> {
        Ok(self.inner.sync_resolve_keep_local()?.to_string())
    }

    pub fn snapshots_json(&self) -> Result<String, CoreError> {
        self.inner
            .snapshots()
            .map(|value| value.to_string())
            .map_err(|e| core_err("storage_error", e))
    }

    pub fn backup_create(&self, document_json: String, path: String) -> Result<String, CoreError> {
        let document = parse_payload_json(&document_json)?;
        self.inner
            .backup_create(&document, Path::new(&path))
            .map(|value| value.to_string())
            .map_err(|e| core_err("storage_error", e))
    }

    pub fn backup_restore(&self, path: String) -> Result<String, CoreError> {
        let outcome = self
            .inner
            .backup_restore(Path::new(&path))
            .map_err(|e| core_err("storage_error", e))?;
        self.notify_listener();
        Ok(outcome.to_string())
    }

    pub fn save_photo(&self, id: String, data_url: String) -> Result<String, CoreError> {
        self.inner
            .save_photo(&id, &data_url)
            .map_err(|e| core_err("storage_error", e))
    }

    pub fn load_photo(&self, key: String) -> Result<String, CoreError> {
        self.inner
            .load_photo(&key)
            .map_err(|e| core_err("storage_error", e))
    }

    pub fn delete_photo(&self, key: String) -> Result<(), CoreError> {
        self.inner
            .delete_photo(&key)
            .map_err(|e| core_err("storage_error", e))
    }

    pub fn database_status(&self) -> String {
        self.inner.database_status().to_string()
    }

    pub fn missing_photos(&self, document_json: String) -> Result<String, CoreError> {
        let document = parse_payload_json(&document_json)?;
        Ok(serde_json::to_string(&self.inner.missing_photos(&document)).unwrap_or_default())
    }

    pub fn batch_quantity(
        &self,
        pharmacy_json: String,
        batch_id: String,
    ) -> Result<f64, CoreError> {
        let pharmacy = parse_payload_json(&pharmacy_json)?;
        Ok(vetcare_domain::batch_quantity(&pharmacy, &batch_id))
    }

    pub fn next_mrn(&self, document_json: String, year: i32) -> Result<String, CoreError> {
        let document = parse_payload_json(&document_json)?;
        let patients = document["patients"].as_array().cloned().unwrap_or_default();
        Ok(vetcare_domain::next_mrn(
            patients
                .iter()
                .filter_map(|p| p.get("mrn").and_then(Value::as_str)),
            year,
        ))
    }

    pub fn can_transition(&self, from: String, to: String) -> bool {
        vetcare_domain::can_transition_appointment(&from, &to)
    }

    pub fn has_clash(
        &self,
        document_json: String,
        vet_name: String,
        starts_at: String,
        duration_min: i64,
        exclude_id: Option<String>,
    ) -> Result<bool, CoreError> {
        let document = parse_payload_json(&document_json)?;
        vetcare_domain::has_appointment_clash(
            &document,
            &vet_name,
            &starts_at,
            duration_min,
            exclude_id.as_deref(),
        )
        .map_err(|e| core_err("invalid_document", e))
    }

    pub fn allocate_fefo(
        &self,
        pharmacy_json: String,
        product_id: String,
        quantity: f64,
    ) -> Result<String, CoreError> {
        // Signature is unchanged (generated bindings/checksums in the
        // shells stay valid); "today" is the current date, matching the
        // JSON dispatch seam.
        let pharmacy = parse_payload_json(&pharmacy_json)?;
        let today = chrono::Utc::now().format("%Y-%m-%d").to_string();
        let allocations = vetcare_domain::allocate_fefo(&pharmacy, &product_id, quantity, &today)?;
        Ok(serde_json::to_string(&allocations).unwrap_or_default())
    }

    pub fn parse_csv(&self, text: String) -> Result<String, CoreError> {
        let rows = vetcare_domain::import::parse_csv_rows(&text)?;
        Ok(json!({ "rows": rows }).to_string())
    }

    pub fn validate_clinic(&self, document_json: String) -> Result<bool, CoreError> {
        let document = parse_payload_json(&document_json)?;
        vetcare_domain::validate_clinic_document(&document)
            .map(|()| true)
            .map_err(|e| core_err("invalid_document", e))
    }
}

#[uniffi::export]
pub fn core_version() -> String {
    VERSION_STR.to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::ffi::CString;

    fn validate(text: &str) -> Option<String> {
        let input = CString::new(text).unwrap();
        let error = vetcare_validate_clinic_document(input.as_ptr());
        if error.is_null() {
            None
        } else {
            let message = unsafe { CStr::from_ptr(error) }
                .to_string_lossy()
                .into_owned();
            vetcare_free_string(error);
            Some(message)
        }
    }

    #[test]
    fn version_is_a_static_c_string() {
        let version = unsafe { CStr::from_ptr(vetcare_version()) }
            .to_str()
            .unwrap();
        assert_eq!(version, "0.6.0");
    }

    #[test]
    fn a_valid_document_validates() {
        let valid = r#"{"clinic":{"id":"clinic-01"},"owners":[],"patients":[],"appointments":[],"visits":[],"attachments":[],"audit":[]}"#;
        assert_eq!(validate(valid), None);
    }

    #[test]
    fn an_invalid_document_reports_the_problem() {
        let error = validate(r#"{"clinic":{"id":"clinic-01"}}"#).unwrap();
        assert_eq!(error, "document.appointments is required");
        assert!(
            validate("not json")
                .unwrap()
                .starts_with("document must be valid JSON")
        );
        let null_error = vetcare_validate_clinic_document(std::ptr::null());
        assert!(!null_error.is_null(), "null input must report an error");
        vetcare_free_string(null_error);
    }

    #[test]
    fn dispatch_roundtrips_a_clinic_document() {
        let engine = Engine::open_in_memory().unwrap();
        let document =
            vetcare_domain::new_clinic_document("clinic-01", "Baan Sathorn", "Asia/Bangkok");
        let saved = dispatch(
            &engine,
            "applyClinicAction",
            &json!({ "action": { "type": "clinic.create", "id": "clinic-01", "name": "Baan Sathorn", "timezone": "Asia/Bangkok" } }),
        );
        assert_eq!(saved["ok"], true, "{saved}");
        let loaded = dispatch(&engine, "loadClinic", &json!({}));
        assert_eq!(loaded["ok"], true, "{loaded}");
        assert_eq!(loaded["value"]["document"]["clinic"]["id"], "clinic-01");

        let mrn = dispatch(
            &engine,
            "nextMrn",
            &json!({ "document": document, "year": 2026 }),
        );
        assert_eq!(mrn["value"], "PT-2026-0001");

        let invalid = dispatch(
            &engine,
            "validateClinic",
            &json!({ "document": { "clinic": {} } }),
        );
        assert_eq!(invalid["ok"], false, "{invalid}");
        assert_eq!(invalid["code"], "invalid_document", "{invalid}");

        let unknown = dispatch(&engine, "nope", &json!({}));
        assert_eq!(unknown["ok"], false, "{unknown}");
    }

    #[test]
    fn dispatch_allocates_fefo() {
        let engine = Engine::open_in_memory().unwrap();
        let document = json!({
            "batches": [
                { "id": "b1", "productId": "p1", "expiryDate": "2026-08", "receivedAt": "2026-01-01T00:00:00Z" }
            ],
            "stockMovements": [
                { "id": "m1", "batchId": "b1", "productId": "p1", "quantityDelta": 4.0 }
            ]
        });
        // Before the batch's expiry month: allocation succeeds.
        let reply = dispatch(
            &engine,
            "allocateFefo",
            &json!({ "document": document, "productId": "p1", "quantity": 3.0, "today": "2026-01-01" }),
        );
        assert_eq!(reply["ok"], true, "{reply}");
        assert_eq!(reply["value"][0]["batchId"], "b1");
        let short = dispatch(
            &engine,
            "allocateFefo",
            &json!({ "document": document, "productId": "p1", "quantity": 99.0, "today": "2026-01-01" }),
        );
        assert_eq!(short["ok"], false, "{short}");
        assert_eq!(short["code"], "insufficient_stock", "{short}");
        // After expiry the same batch allocates nothing.
        let expired = dispatch(
            &engine,
            "allocateFefo",
            &json!({ "document": document, "productId": "p1", "quantity": 3.0, "today": "2026-12-01" }),
        );
        assert_eq!(expired["ok"], false, "{expired}");
        assert_eq!(expired["code"], "insufficient_stock", "{expired}");
    }

    #[test]
    fn dispatch_applies_clinic_actions_and_codes_errors() {
        let engine = Engine::open_in_memory().unwrap();
        let document =
            vetcare_domain::new_clinic_document("clinic-01", "Baan Sathorn", "Asia/Bangkok");
        assert!(
            dispatch(
                &engine,
                "applyClinicAction",
                &json!({ "action": { "type": "clinic.create", "id": "clinic-01", "name": "Baan Sathorn", "timezone": "Asia/Bangkok" } }),
            )["ok"]
                .as_bool()
                .unwrap()
        );
        let _ = document;
        let registered = dispatch(
            &engine,
            "applyClinicAction",
            &json!({ "action": {
                "type": "patient.register",
                "ownerName": "Kanya",
                "ownerPhone": "081",
                "patient": { "name": "Mocha", "species": "Dog", "breed": "", "sex": "Male", "birthDate": "" },
                "year": 2026,
            } }),
        );
        assert_eq!(registered["ok"], true, "{registered}");
        assert_eq!(registered["value"]["result"]["mrn"], "PT-2026-0001");
        let loaded = dispatch(&engine, "loadClinic", &json!({}));
        assert_eq!(
            loaded["value"]["document"]["patients"]
                .as_array()
                .unwrap()
                .len(),
            1
        );

        let unknown = dispatch(&engine, "nope", &json!({}));
        assert_eq!(unknown["code"], "unknown_method", "{unknown}");
        let clash = dispatch(
            &engine,
            "applyClinicAction",
            &json!({ "action": { "type": "appointment.book", "patientId": "missing", "startsAt": "2026-12-08T10:00:00Z", "vetName": "Dr. Pim" } }),
        );
        assert_eq!(clash["code"], "not_found", "{clash}");
    }

    #[test]
    fn engine_call_roundtrips_through_the_c_abi() {
        let dir = tempfile::tempdir().unwrap();
        let dir_text = CString::new(dir.path().to_str().unwrap()).unwrap();
        let handle = vetcare_engine_open(dir_text.as_ptr());
        assert!(!handle.is_null(), "engine must open");
        let method = CString::new("loadClinic").unwrap();
        let reply_ptr = vetcare_engine_call(handle, method.as_ptr(), std::ptr::null());
        assert!(!reply_ptr.is_null());
        let reply: Value =
            serde_json::from_str(unsafe { CStr::from_ptr(reply_ptr) }.to_str().unwrap()).unwrap();
        assert_eq!(reply["ok"], true, "{reply}");
        assert_eq!(reply["value"]["document"], Value::Null);
        vetcare_free_string(reply_ptr);
        vetcare_engine_close(handle);
    }
    #[test]
    fn dispatch_runs_the_contract_workflow() {
        // Golden workflow (apps/core/vetcare-storage/tests/contract-tests/workflow.json) via dispatch.
        let engine = Engine::open_in_memory().unwrap();
        let created = dispatch(
            &engine,
            "applyClinicAction",
            &json!({ "action": { "type": "clinic.create", "id": "clinic-01", "name": "Baan Sathorn Animal Clinic", "timezone": "Asia/Bangkok" } }),
        );
        assert_eq!(created["ok"], true, "{created}");

        let registered = dispatch(
            &engine,
            "applyClinicAction",
            &json!({ "action": {
                "type": "patient.register",
                "ownerName": "Kanya Thongdee", "ownerPhone": "0812345678",
                "patient": { "name": "Mocha", "species": "Dog", "breed": "Thai Ridgeback", "sex": "Male", "birthDate": "2021-03-12" },
                "year": 2026,
            } }),
        );
        assert_eq!(registered["ok"], true, "{registered}");
        assert_eq!(registered["value"]["result"]["mrn"], "PT-2026-0001");
        let patient_id = registered["value"]["result"]["patientId"]
            .as_str()
            .unwrap()
            .to_string();

        let booked = dispatch(
            &engine,
            "applyClinicAction",
            &json!({ "action": {
                "type": "appointment.book", "patientId": patient_id,
                "startsAt": "2026-12-08T10:00:00+07:00", "durationMin": 30,
                "reason": "Check-up", "vetName": "Dr. Pim",
            } }),
        );
        assert_eq!(booked["ok"], true, "{booked}");
        let appointment_id = booked["value"]["result"]["appointmentId"]
            .as_str()
            .unwrap()
            .to_string();

        let clash = dispatch(
            &engine,
            "applyClinicAction",
            &json!({ "action": {
                "type": "appointment.book", "patientId": patient_id,
                "startsAt": "2026-12-08T10:15:00+07:00", "durationMin": 30,
                "reason": "Overlap", "vetName": "Dr. Pim",
            } }),
        );
        assert_eq!(clash["code"], "appointment_clash", "{clash}");

        dispatch(
            &engine,
            "applyClinicAction",
            &json!({ "action": { "type": "appointment.transition", "appointmentId": appointment_id, "to": "checked_in" } }),
        );
        let board = dispatch(&engine, "dayBoard", &json!({ "date": "2026-12-08" }));
        assert_eq!(
            board["value"]["waitingQueue"].as_array().unwrap().len(),
            1,
            "{board}"
        );

        let started = dispatch(
            &engine,
            "applyClinicAction",
            &json!({ "action": { "type": "appointment.transition", "appointmentId": appointment_id, "to": "in_consult" } }),
        );
        assert_eq!(started["ok"], true, "{started}");
        assert!(
            started["value"]["result"]["visitId"].is_string(),
            "{started}"
        );

        let found = dispatch(&engine, "searchPatients", &json!({ "query": "mocha" }));
        assert_eq!(found["value"].as_array().unwrap().len(), 1, "{found}");
    }
}
