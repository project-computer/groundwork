//! VetCare native bridge (ADR-0034): the surface the native apps call —
//! Android (JNI, `com.vetcare.core.NativeBridge`), iOS & macOS
//! (XCFramework + Swift wrapper), Windows (`vetcare_ffi.dll` + P/Invoke).
//! Linux links the crates directly and does not use this ABI.
//!
//! One generic entry point drives the opened [`Engine`]:
//! `vetcare_engine_call(handle, method, payloadJson) -> String` where the
//! reply is always JSON: `{"ok":true,"value":…}` or
//! `{"ok":false,"error":"…"}`. Methods: `loadClinic`, `saveClinic`,
//! `loadPharmacy`, `savePharmacy`, `savePhoto`, `loadPhoto`,
//! `deletePhoto`, `missingPhotos`, `databaseStatus`, `backupCreate`,
//! `backupInspect`, `backupRestore`, `snapshots`, `validateClinic`,
//! `validatePharmacy`, `nextMrn`, `newClinicDocument`,
//! `newPharmacyDocument`, `canTransition`, `hasClash`, `batchQuantity`,
//! `allocateFefo`, `syncPush`, `syncPull`, `syncRegisterDevice`,
//! `syncListDevices`, `syncRevokeDevice`, `applyClinicAction` (core-applied
//! patient/appointment intents — see `vetcare_domain::actions`).
//!
//! Ownership: every `*mut c_char` returned here is yours — release it
//! with [`vetcare_free_string`]. Inputs are borrowed C strings and must
//! outlive the call.

use std::ffi::{c_char, CStr, CString};
use std::path::PathBuf;

use serde::Serialize;
use serde_json::{json, Value};
use vetcare_storage::{engine::Engine, sync::SyncConfig};

const VERSION: &[u8] = b"0.3.0\0";
#[cfg_attr(not(target_os = "android"), allow(dead_code))] // used by the JNI bridge
const VERSION_STR: &str = "0.3.0";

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

fn sync_config(payload: &Value) -> Result<SyncConfig, String> {
    let config = payload
        .get("config")
        .ok_or_else(|| "payload.config is required".to_string())?;
    Ok(SyncConfig {
        base_url: str_field(config, "baseUrl")?.to_string(),
        token: str_field(config, "token")?.to_string(),
        clinic_id: str_field(config, "clinicId")?.to_string(),
        device_id: str_field(config, "deviceId")?.to_string(),
        device_name: str_field(config, "deviceName")?.to_string(),
    })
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
        "loadClinic" => from_result(
            engine
                .load_clinic_document()
                .map(|document| json!({ "document": document })),
        ),
        "saveClinic" => match doc_field(payload, "document") {
            Ok(document) => {
                from_result(engine.save_clinic_document(document).map(|()| json!(true)))
            }
            Err(error) => err(error),
        },
        "loadPharmacy" => from_result(
            engine
                .load_pharmacy_document()
                .map(|document| json!({ "document": document })),
        ),
        "savePharmacy" => match doc_field(payload, "document") {
            Ok(document) => from_result(
                engine
                    .save_pharmacy_document(document)
                    .map(|()| json!(true)),
            ),
            Err(error) => err(error),
        },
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
        "allocateFefo" => from_result((|| {
            let quantity = payload
                .get("quantity")
                .and_then(Value::as_f64)
                .ok_or_else(|| "payload.quantity is required".to_string())?;
            vetcare_domain::allocate_fefo(
                doc_field(payload, "document")?,
                str_field(payload, "productId")?,
                quantity,
            )
        })()),
        "applyPharmacyAction" => from_result(engine.apply_pharmacy_action(
            match doc_field(payload, "action") {
                Ok(action) => action,
                Err(error) => return err(error),
            },
        )),
        "parseCsv" => from_result((|| {
            vetcare_domain::import::parse_csv_rows(str_field(payload, "text")?)
        })()),
        "importRows" => from_result((|| {
            let rows = payload
                .get("rows")
                .and_then(Value::as_array)
                .ok_or_else(|| "payload.rows is required".to_string())?;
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
            let source = payload
                .get("source")
                .and_then(Value::as_str)
                .unwrap_or("a spreadsheet");
            vetcare_domain::import::apply_import_rows(
                doc_field(payload, "document")?,
                rows,
                year,
                source,
            )
        })()),
        "importCsv" => from_result((|| {
            let rows = vetcare_domain::import::parse_csv_rows(str_field(payload, "text")?)?;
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
            let source = payload
                .get("source")
                .and_then(Value::as_str)
                .unwrap_or("a spreadsheet");
            vetcare_domain::import::apply_import_rows(
                doc_field(payload, "document")?,
                &rows,
                year,
                source,
            )
        })()),
        "applyClinicAction" => from_result(engine.apply_clinic_action(
            match doc_field(payload, "action") {
                Ok(action) => action,
                Err(error) => return err(error),
            },
        )),
        "syncPush" => from_result((|| {
            let config = sync_config(payload)?;
            let base_version = payload
                .get("baseVersion")
                .and_then(Value::as_i64)
                .unwrap_or(0);
            let request_id = str_field(payload, "requestId")?;
            vetcare_storage::sync::push(
                &config,
                base_version,
                request_id,
                doc_field(payload, "document")?,
            )
        })()),
        "syncPull" => from_result((|| {
            let config = sync_config(payload)?;
            let since = payload.get("since").and_then(Value::as_i64).unwrap_or(0);
            vetcare_storage::sync::pull(&config, since)
        })()),
        "syncRegisterDevice" => from_result(
            sync_config(payload).and_then(|c| vetcare_storage::sync::register_device(&c)),
        ),
        "syncListDevices" => {
            from_result(sync_config(payload).and_then(|c| vetcare_storage::sync::list_devices(&c)))
        }
        "syncRevokeDevice" => from_result((|| {
            let config = sync_config(payload)?;
            vetcare_storage::sync::revoke_device(&config, str_field(payload, "deviceId")?)
        })()),
        other => err(format!("unknown method: {other}")),
    }
}

/// Core version handshake: native shells compare this against the version
/// they were built against before calling anything else. The returned
/// pointer is static — do not free it.
#[no_mangle]
pub extern "C" fn vetcare_version() -> *const c_char {
    VERSION.as_ptr().cast()
}

/// Validates a clinic document's JSON text against the shared guard.
/// Returns null when valid, otherwise an owned error message (free with
/// [`vetcare_free_string`]).
#[no_mangle]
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
#[no_mangle]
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
#[no_mangle]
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
#[no_mangle]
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
#[no_mangle]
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

#[cfg(target_os = "android")]
mod jni_bridge {
    use super::{dispatch, Engine, VERSION_STR};
    use jni::objects::{JClass, JString};
    use jni::sys::{jlong, jstring};
    use jni::JNIEnv;
    use serde_json::{json, Value};
    use std::path::PathBuf;

    fn string(env: &mut JNIEnv<'_>, value: &JString<'_>) -> String {
        match env.get_string(value) {
            Ok(text) => text.to_string_lossy().into_owned(),
            Err(_) => String::new(),
        }
    }

    fn reply(env: &mut JNIEnv<'_>, value: Value) -> jstring {
        match env.new_string(value.to_string()) {
            Ok(text) => text.into_raw(),
            Err(_) => std::ptr::null_mut(),
        }
    }

    #[no_mangle]
    pub extern "system" fn Java_com_vetcare_core_NativeBridge_nativeVersion(
        env: JNIEnv<'_>,
        _class: JClass<'_>,
    ) -> jstring {
        match env.new_string(VERSION_STR) {
            Ok(text) => text.into_raw(),
            Err(_) => std::ptr::null_mut(),
        }
    }

    #[no_mangle]
    pub extern "system" fn Java_com_vetcare_core_NativeBridge_nativeOpen(
        mut env: JNIEnv<'_>,
        _class: JClass<'_>,
        data_dir: JString<'_>,
    ) -> jlong {
        match Engine::open(&PathBuf::from(string(&mut env, &data_dir))) {
            Ok(engine) => Box::into_raw(Box::new(engine)) as jlong,
            Err(_) => 0,
        }
    }

    #[no_mangle]
    pub extern "system" fn Java_com_vetcare_core_NativeBridge_nativeClose(
        _env: JNIEnv<'_>,
        _class: JClass<'_>,
        handle: jlong,
    ) {
        if handle != 0 {
            // SAFETY: handles originate from nativeOpen and close once.
            unsafe {
                drop(Box::from_raw(handle as *mut Engine));
            }
        }
    }

    #[no_mangle]
    pub extern "system" fn Java_com_vetcare_core_NativeBridge_nativeCall(
        mut env: JNIEnv<'_>,
        _class: JClass<'_>,
        handle: jlong,
        method: JString<'_>,
        payload_json: JString<'_>,
    ) -> jstring {
        let method = string(&mut env, &method);
        let payload_text = string(&mut env, &payload_json);
        let value = if handle == 0 {
            json!({ "ok": false, "error": "engine is not open" })
        } else {
            // SAFETY: handles originate from nativeOpen and close once.
            let engine = unsafe { &*(handle as *mut Engine) };
            let payload: Value = serde_json::from_str(&payload_text)
                .unwrap_or_else(|_| json!({ "__parseError": payload_text }));
            if payload.get("__parseError").is_some() {
                json!({ "ok": false, "error": "payload must be valid JSON" })
            } else {
                dispatch(engine, &method, &payload)
            }
        };
        reply(&mut env, value)
    }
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
        assert_eq!(version, "0.3.0");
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
        assert!(validate("not json")
            .unwrap()
            .starts_with("document must be valid JSON"));
        let null_error = vetcare_validate_clinic_document(std::ptr::null());
        assert!(!null_error.is_null(), "null input must report an error");
        vetcare_free_string(null_error);
    }

    #[test]
    fn dispatch_roundtrips_a_clinic_document() {
        let engine = Engine::open_in_memory().unwrap();
        let document =
            vetcare_domain::new_clinic_document("clinic-01", "Baan Sathorn", "Asia/Bangkok");
        let saved = dispatch(&engine, "saveClinic", &json!({ "document": document }));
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
            "saveClinic",
            &json!({ "document": { "clinic": {} } }),
        );
        assert_eq!(invalid["ok"], false, "{invalid}");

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
        let reply = dispatch(
            &engine,
            "allocateFefo",
            &json!({ "document": document, "productId": "p1", "quantity": 3.0 }),
        );
        assert_eq!(reply["ok"], true, "{reply}");
        assert_eq!(reply["value"][0]["batchId"], "b1");
        let short = dispatch(
            &engine,
            "allocateFefo",
            &json!({ "document": document, "productId": "p1", "quantity": 99.0 }),
        );
        assert_eq!(short["ok"], false, "{short}");
    }

    #[test]
    fn dispatch_applies_clinic_actions_and_codes_errors() {
        let engine = Engine::open_in_memory().unwrap();
        let document =
            vetcare_domain::new_clinic_document("clinic-01", "Baan Sathorn", "Asia/Bangkok");
        assert!(
            dispatch(&engine, "saveClinic", &json!({ "document": document }))["ok"]
                .as_bool()
                .unwrap()
        );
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
}
