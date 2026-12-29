use axum::{
    Json, Router,
    extract::State,
    routing::{get, post},
};
use serde::{Deserialize, Serialize};
use ts_rs::TS;
use uuid::Uuid;

use crate::{
    AppState, change_log,
    domain::visit::{MediaType, UploadStatus, VisitAttachment},
    error::AppError,
    validation,
};

use super::extract::{ApiJson, ApiPath, CurrentDevice};

const MAX_UPLOAD_BYTES: i64 = 100 * 1024 * 1024;

#[derive(Debug, Clone, Deserialize, TS)]
#[ts(export, export_to = "../../../packages/api-client/src/generated/")]
pub struct PresignRequest {
    pub attachment_id: Uuid,
    /// Optional: patient-level documents are not linked to one Visit.
    #[serde(default)]
    #[ts(optional)]
    pub visit_id: Option<Uuid>,
    pub patient_id: Uuid,
    pub mime_type: String,
    #[ts(type = "number")]
    pub byte_size: i64,
    #[serde(default)]
    pub caption: String,
    #[serde(default = "default_category")]
    pub category: String,
    #[serde(default)]
    #[ts(optional)]
    pub content_hash: Option<String>,
}

fn default_category() -> String {
    "general".to_owned()
}

#[derive(Debug, Clone, Serialize, TS)]
#[ts(export, export_to = "../../../packages/api-client/src/generated/")]
pub struct PresignResponse {
    pub attachment_id: Uuid,
    pub storage_key: String,
    pub upload_url: String,
    pub expires_in: u64,
}

#[derive(Debug, Clone, Deserialize, TS)]
#[ts(export, export_to = "../../../packages/api-client/src/generated/")]
pub struct ConfirmRequest {
    pub attachment_id: Uuid,
}

#[derive(Debug, Clone, Serialize, TS)]
#[ts(export, export_to = "../../../packages/api-client/src/generated/")]
pub struct MediaUrlResponse {
    pub url: String,
    pub expires_in: u64,
}

pub(crate) fn routes() -> Router<AppState> {
    Router::new()
        .route("/v1/media/presign", post(presign))
        .route("/v1/media/confirm", post(confirm))
        .route("/v1/media/{id}/url", get(download_url))
}

/// Returns a short-lived GET URL for an uploaded attachment in the caller's
/// clinic. Pending or missing rows stay hidden.
pub(crate) async fn download_url(
    State(state): State<AppState>,
    CurrentDevice(device): CurrentDevice,
    ApiPath(id): ApiPath<Uuid>,
) -> Result<Json<MediaUrlResponse>, AppError> {
    let storage_key = sqlx::query_scalar::<_, String>(
        "SELECT storage_key FROM visit_attachments
         WHERE id = $1 AND clinic_id = $2 AND upload_status = 'uploaded'",
    )
    .bind(id)
    .bind(device.clinic_id)
    .fetch_optional(&state.db)
    .await?
    .ok_or(AppError::NotFound)?;
    let url = state.storage.presign_get(&storage_key).await?;
    Ok(Json(MediaUrlResponse {
        url,
        expires_in: state.storage.presign_ttl_secs(),
    }))
}

/// Creates (or re-uses) the pending attachment row in the caller's clinic and
/// returns a presigned PUT URL. Retrying with the same `attachment_id` never
/// duplicates a gallery entry.
pub(crate) async fn presign(
    State(state): State<AppState>,
    CurrentDevice(device): CurrentDevice,
    ApiJson(body): ApiJson<PresignRequest>,
) -> Result<Json<PresignResponse>, AppError> {
    validate_byte_size(body.byte_size)?;
    validation::non_nil(body.attachment_id, "attachment_id")?;
    validation::non_nil(body.patient_id, "patient_id")?;
    if body.visit_id.is_some_and(|id| id.is_nil()) {
        return Err(AppError::validation("visit_id must not be the nil UUID"));
    }
    validate_metadata(
        &body.mime_type,
        &body.caption,
        &body.category,
        body.content_hash.as_deref(),
    )?;

    let mime_type = body.mime_type.trim().to_ascii_lowercase();
    let media_type = media_type_for(&mime_type)?;
    let clinic_id = device.clinic_id;

    if let Some(visit_id) = body.visit_id {
        let visit_patient = sqlx::query_scalar::<_, Uuid>(
            "SELECT patient_id FROM visits WHERE id = $1 AND clinic_id = $2",
        )
        .bind(visit_id)
        .bind(clinic_id)
        .fetch_optional(&state.db)
        .await?
        .ok_or(AppError::NotFound)?;
        if visit_patient != body.patient_id {
            return Err(AppError::validation(
                "patient_id does not belong to this visit",
            ));
        }
    }

    let patient_exists =
        sqlx::query_scalar::<_, Uuid>("SELECT id FROM patients WHERE id = $1 AND clinic_id = $2")
            .bind(body.patient_id)
            .bind(clinic_id)
            .fetch_optional(&state.db)
            .await?
            .is_some();
    if !patient_exists {
        return Err(AppError::NotFound);
    }

    let storage_key = storage_key(
        clinic_id,
        body.visit_id,
        body.patient_id,
        body.attachment_id,
        &mime_type,
    );

    let inserted = sqlx::query_scalar::<_, UploadStatus>(
        "INSERT INTO visit_attachments
             (id, clinic_id, visit_id, patient_id, media_type, mime_type, storage_key,
              caption, category, content_hash, upload_status, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'pending', NOW(), NOW())
         ON CONFLICT (id) DO UPDATE
         SET caption = EXCLUDED.caption, category = EXCLUDED.category,
             media_type = EXCLUDED.media_type, mime_type = EXCLUDED.mime_type,
             storage_key = EXCLUDED.storage_key,
             content_hash = COALESCE(EXCLUDED.content_hash, visit_attachments.content_hash),
             updated_at = NOW()
         WHERE visit_attachments.clinic_id = EXCLUDED.clinic_id
           AND visit_attachments.visit_id IS NOT DISTINCT FROM EXCLUDED.visit_id
           AND visit_attachments.patient_id = EXCLUDED.patient_id
           AND visit_attachments.upload_status <> 'uploaded'
         RETURNING upload_status",
    )
    .bind(body.attachment_id)
    .bind(clinic_id)
    .bind(body.visit_id)
    .bind(body.patient_id)
    .bind(media_type)
    .bind(&mime_type)
    .bind(&storage_key)
    .bind(body.caption.trim())
    .bind(body.category.trim())
    .bind(body.content_hash.as_deref().map(str::trim))
    .fetch_optional(&state.db)
    .await?;

    if inserted.is_none() {
        return Err(AppError::conflict(
            "attachment already exists for another visit or is already uploaded",
        ));
    }

    let upload_url = state.storage.presign_put(&storage_key, &mime_type).await?;

    Ok(Json(PresignResponse {
        attachment_id: body.attachment_id,
        storage_key,
        upload_url,
        expires_in: state.storage.presign_ttl_secs(),
    }))
}

/// Marks the binary as uploaded only after the object store confirms it
/// exists and its verified size is within bounds. The attachment stays
/// pending until then, so other devices never see a missing object.
pub(crate) async fn confirm(
    State(state): State<AppState>,
    CurrentDevice(device): CurrentDevice,
    ApiJson(body): ApiJson<ConfirmRequest>,
) -> Result<Json<VisitAttachment>, AppError> {
    let clinic_id = device.clinic_id;

    let attachment = sqlx::query_as::<_, VisitAttachment>(
        "SELECT * FROM visit_attachments WHERE id = $1 AND clinic_id = $2",
    )
    .bind(body.attachment_id)
    .bind(clinic_id)
    .fetch_optional(&state.db)
    .await?
    .ok_or(AppError::NotFound)?;

    if attachment.upload_status == UploadStatus::Uploaded {
        return Ok(Json(attachment));
    }

    let object_size = state.storage.head(&attachment.storage_key).await?;
    let byte_size = verified_size(object_size)?;

    let mut tx = state.db.begin().await?;
    change_log::lock_clinic(tx.as_mut(), clinic_id).await?;

    let updated = sqlx::query_as::<_, VisitAttachment>(
        "UPDATE visit_attachments
         SET upload_status = 'uploaded', byte_size = $3, updated_at = NOW()
         WHERE id = $1 AND clinic_id = $2 AND upload_status <> 'uploaded'
         RETURNING *",
    )
    .bind(body.attachment_id)
    .bind(clinic_id)
    .bind(byte_size)
    .fetch_optional(tx.as_mut())
    .await?;

    if let Some(attachment) = updated {
        let device_id = Some(device.device_id);
        if let Some(visit_id) = attachment.visit_id {
            sqlx::query("UPDATE visits SET updated_at = NOW() WHERE id = $1 AND clinic_id = $2")
                .bind(visit_id)
                .bind(clinic_id)
                .execute(tx.as_mut())
                .await?;
            change_log::record(tx.as_mut(), clinic_id, "visit", visit_id, device_id).await?;
        }
        change_log::record(
            tx.as_mut(),
            clinic_id,
            "visit_attachment",
            attachment.id,
            device_id,
        )
        .await?;
        tx.commit().await?;
        return Ok(Json(attachment));
    }

    drop(tx);
    let current = sqlx::query_as::<_, VisitAttachment>(
        "SELECT * FROM visit_attachments WHERE id = $1 AND clinic_id = $2",
    )
    .bind(body.attachment_id)
    .bind(clinic_id)
    .fetch_optional(&state.db)
    .await?
    .ok_or(AppError::NotFound)?;
    Ok(Json(current))
}

fn validate_byte_size(byte_size: i64) -> Result<(), AppError> {
    if (1..=MAX_UPLOAD_BYTES).contains(&byte_size) {
        return Ok(());
    }
    Err(AppError::validation(format!(
        "byte_size must be between 1 and {MAX_UPLOAD_BYTES}"
    )))
}

/// Checks the size HEADed from object storage before an attachment becomes
/// visible. Missing/empty/oversized objects are conflicts the client can
/// resolve by uploading again and retrying confirm.
fn verified_size(object_size: Option<i64>) -> Result<i64, AppError> {
    let Some(size) = object_size else {
        return Err(AppError::conflict(
            "uploaded object was not found in object storage",
        ));
    };
    if !(1..=MAX_UPLOAD_BYTES).contains(&size) {
        return Err(AppError::conflict(format!(
            "uploaded object size {size} is outside 1..={MAX_UPLOAD_BYTES}"
        )));
    }
    Ok(size)
}

fn storage_key(
    clinic_id: Uuid,
    visit_id: Option<Uuid>,
    patient_id: Uuid,
    attachment_id: Uuid,
    mime_type: &str,
) -> String {
    let extension = extension_for(mime_type);
    match visit_id {
        Some(visit_id) => {
            format!("clinics/{clinic_id}/visits/{visit_id}/{attachment_id}.{extension}")
        }
        None => format!("clinics/{clinic_id}/patients/{patient_id}/{attachment_id}.{extension}"),
    }
}

fn validate_metadata(
    mime_type: &str,
    caption: &str,
    category: &str,
    content_hash: Option<&str>,
) -> Result<(), AppError> {
    let mime = mime_type.trim();
    if mime.is_empty() || mime.len() > 100 || !mime.is_ascii() {
        return Err(AppError::validation("mime_type is not a valid media type"));
    }
    validation::bounded_text(caption.trim(), "caption", 200)?;
    let category = category.trim();
    if category.is_empty()
        || category.len() > 32
        || !category
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
    {
        return Err(AppError::validation(
            "category must be 1-32 ASCII letters, digits, '-' or '_'",
        ));
    }
    if let Some(hash) = content_hash.map(str::trim).filter(|hash| !hash.is_empty())
        && (hash.len() != 64 || !hash.chars().all(|c| c.is_ascii_hexdigit()))
    {
        return Err(AppError::validation(
            "content_hash must be a hex-encoded SHA-256 digest",
        ));
    }
    Ok(())
}

fn media_type_for(mime_type: &str) -> Result<MediaType, AppError> {
    match mime_type {
        "image/webp" | "image/jpeg" | "image/png" | "image/gif" => Ok(MediaType::Photo),
        "audio/m4a" | "audio/mp4" | "audio/x-m4a" | "audio/wav" | "audio/x-wav" | "audio/webm" => {
            Ok(MediaType::Audio)
        }
        "application/pdf" | "text/plain" => Ok(MediaType::Document),
        _ => Err(AppError::validation(format!(
            "unsupported mime type: {mime_type}"
        ))),
    }
}

fn extension_for(mime_type: &str) -> &'static str {
    match mime_type {
        "image/webp" => "webp",
        "image/jpeg" => "jpg",
        "image/png" => "png",
        "audio/m4a" | "audio/mp4" | "audio/x-m4a" => "m4a",
        "audio/wav" | "audio/x-wav" => "wav",
        "audio/webm" => "webm",
        "application/pdf" => "pdf",
        "text/plain" => "txt",
        _ => "bin",
    }
}

#[cfg(test)]
mod tests {
    use super::{
        MAX_UPLOAD_BYTES, extension_for, media_type_for, storage_key, validate_byte_size,
        validate_metadata, verified_size,
    };
    use crate::{domain::visit::MediaType, error::AppError};
    use uuid::Uuid;

    #[test]
    fn classifies_supported_media() {
        assert!(matches!(media_type_for("image/webp"), Ok(MediaType::Photo)));
        assert!(matches!(media_type_for("audio/m4a"), Ok(MediaType::Audio)));
        assert!(matches!(
            media_type_for("application/pdf"),
            Ok(MediaType::Document)
        ));
        assert!(media_type_for("application/zip").is_err());
        assert!(media_type_for("text/html").is_err());
        assert!(media_type_for("image/svg+xml").is_err());
    }

    #[test]
    fn validates_upload_metadata() {
        let hash = "a".repeat(64);
        assert!(validate_metadata("image/webp", "photo", "photo", Some(&hash)).is_ok());
        assert!(validate_metadata("image/webp", "photo", "general", None).is_ok());
        assert!(validate_metadata("", "photo", "photo", None).is_err());
        assert!(validate_metadata("image/webp", &"x".repeat(201), "photo", None).is_err());
        assert!(validate_metadata("image/webp", "photo", "bad category", None).is_err());
        assert!(validate_metadata("image/webp", "photo", "photo", Some("short")).is_err());
    }

    #[test]
    fn keeps_known_extensions() {
        assert_eq!(extension_for("image/webp"), "webp");
        assert_eq!(extension_for("audio/m4a"), "m4a");
        assert_eq!(extension_for("application/octet-stream"), "bin");
    }

    #[test]
    fn bounds_upload_byte_size() {
        assert!(validate_byte_size(1).is_ok());
        assert!(validate_byte_size(MAX_UPLOAD_BYTES).is_ok());
        assert!(validate_byte_size(0).is_err());
        assert!(validate_byte_size(MAX_UPLOAD_BYTES + 1).is_err());
    }

    #[test]
    fn verifies_headed_object_sizes() {
        assert_eq!(verified_size(Some(42)).expect("valid object"), 42);
        assert!(matches!(verified_size(None), Err(AppError::Conflict(_))));
        assert!(matches!(verified_size(Some(0)), Err(AppError::Conflict(_))));
        assert!(matches!(
            verified_size(Some(MAX_UPLOAD_BYTES + 1)),
            Err(AppError::Conflict(_))
        ));
    }

    #[test]
    fn builds_clinic_and_visit_scoped_storage_key() {
        let clinic_id = Uuid::from_u128(9);
        let visit_id = Uuid::from_u128(1);
        let patient_id = Uuid::from_u128(3);
        let attachment_id = Uuid::from_u128(2);
        assert_eq!(
            storage_key(
                clinic_id,
                Some(visit_id),
                patient_id,
                attachment_id,
                "image/webp"
            ),
            format!("clinics/{clinic_id}/visits/{visit_id}/{attachment_id}.webp")
        );
        assert_eq!(
            storage_key(
                clinic_id,
                None,
                patient_id,
                attachment_id,
                "application/pdf"
            ),
            format!("clinics/{clinic_id}/patients/{patient_id}/{attachment_id}.pdf")
        );
    }
}
