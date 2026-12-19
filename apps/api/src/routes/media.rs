use axum::{Json, extract::State};
use serde::{Deserialize, Serialize};
use ts_rs::TS;
use uuid::Uuid;

use crate::{
    AppState,
    domain::visit::{MediaType, UploadStatus, VisitAttachment},
    error::AppError,
};

const MAX_UPLOAD_BYTES: i64 = 100 * 1024 * 1024;

#[derive(Debug, Clone, Deserialize, TS)]
#[ts(export, export_to = "../../../packages/api-client/src/generated/")]
pub struct PresignRequest {
    pub attachment_id: Uuid,
    pub visit_id: Uuid,
    pub patient_id: Uuid,
    pub mime_type: String,
    #[ts(type = "number")]
    pub byte_size: i64,
    #[serde(default)]
    pub caption: String,
    #[serde(default = "default_category")]
    pub category: String,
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

/// Creates (or re-uses) the pending attachment row and returns a presigned
/// PUT URL. Retrying with the same `attachment_id` never duplicates a gallery
/// entry.
pub async fn presign(
    State(state): State<AppState>,
    Json(body): Json<PresignRequest>,
) -> Result<Json<PresignResponse>, AppError> {
    if body.byte_size <= 0 || body.byte_size > MAX_UPLOAD_BYTES {
        return Err(AppError::Validation(format!(
            "byte_size must be between 1 and {MAX_UPLOAD_BYTES}"
        )));
    }

    let media_type = media_type_for(&body.mime_type)?;

    let visit_patient =
        sqlx::query_scalar::<_, Uuid>("SELECT patient_id FROM visits WHERE id = $1")
            .bind(body.visit_id)
            .fetch_optional(&state.db)
            .await?
            .ok_or(AppError::NotFound)?;
    if visit_patient != body.patient_id {
        return Err(AppError::Validation(
            "patient_id does not belong to this visit".to_owned(),
        ));
    }

    let storage_key = format!(
        "visits/{}/{}.{}",
        body.visit_id,
        body.attachment_id,
        extension_for(&body.mime_type)
    );

    let inserted = sqlx::query_scalar::<_, UploadStatus>(
        "INSERT INTO visit_attachments
             (id, visit_id, patient_id, media_type, storage_key, caption, category,
              upload_status, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'pending', NOW(), NOW())
         ON CONFLICT (id) DO UPDATE
         SET caption = EXCLUDED.caption, category = EXCLUDED.category, updated_at = NOW()
         WHERE visit_attachments.visit_id = EXCLUDED.visit_id
           AND visit_attachments.patient_id = EXCLUDED.patient_id
           AND visit_attachments.upload_status <> 'uploaded'
         RETURNING upload_status",
    )
    .bind(body.attachment_id)
    .bind(body.visit_id)
    .bind(body.patient_id)
    .bind(media_type)
    .bind(&storage_key)
    .bind(&body.caption)
    .bind(&body.category)
    .fetch_optional(&state.db)
    .await?;

    if inserted.is_none() {
        return Err(AppError::Conflict(
            "attachment already exists for another visit or is already uploaded".to_owned(),
        ));
    }

    let upload_url = state
        .storage
        .presign_put(&storage_key, &body.mime_type)
        .await?;

    Ok(Json(PresignResponse {
        attachment_id: body.attachment_id,
        storage_key,
        upload_url,
        expires_in: 15 * 60,
    }))
}

/// Marks the binary as uploaded after the object store accepted it.
pub async fn confirm(
    State(state): State<AppState>,
    Json(body): Json<ConfirmRequest>,
) -> Result<Json<VisitAttachment>, AppError> {
    let updated = sqlx::query_as::<_, VisitAttachment>(
        "UPDATE visit_attachments
         SET upload_status = 'uploaded', updated_at = NOW()
         WHERE id = $1 AND upload_status <> 'uploaded'
         RETURNING *",
    )
    .bind(body.attachment_id)
    .fetch_optional(&state.db)
    .await?;

    let attachment = match updated {
        Some(attachment) => attachment,
        None => {
            sqlx::query_as::<_, VisitAttachment>("SELECT * FROM visit_attachments WHERE id = $1")
                .bind(body.attachment_id)
                .fetch_optional(&state.db)
                .await?
                .ok_or(AppError::NotFound)?
        }
    };

    sqlx::query("UPDATE visits SET updated_at = NOW() WHERE id = $1")
        .bind(attachment.visit_id)
        .execute(&state.db)
        .await?;

    Ok(Json(attachment))
}

fn media_type_for(mime_type: &str) -> Result<MediaType, AppError> {
    if mime_type.starts_with("image/") {
        Ok(MediaType::Photo)
    } else if mime_type.starts_with("audio/") {
        Ok(MediaType::Audio)
    } else {
        Err(AppError::Validation(format!(
            "unsupported mime type: {mime_type}"
        )))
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
        _ => "bin",
    }
}

#[cfg(test)]
mod tests {
    use super::{extension_for, media_type_for};
    use crate::domain::visit::MediaType;

    #[test]
    fn classifies_supported_media() {
        assert!(matches!(media_type_for("image/webp"), Ok(MediaType::Photo)));
        assert!(matches!(media_type_for("audio/m4a"), Ok(MediaType::Audio)));
        assert!(media_type_for("application/pdf").is_err());
    }

    #[test]
    fn keeps_known_extensions() {
        assert_eq!(extension_for("image/webp"), "webp");
        assert_eq!(extension_for("audio/m4a"), "m4a");
        assert_eq!(extension_for("application/octet-stream"), "bin");
    }
}
