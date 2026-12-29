#!/usr/bin/env bash
set -euo pipefail

require() {
  local name
  for name in "$@"; do
    if [[ -z "${!name:-}" ]]; then
      echo "backup: $name is required" >&2
      exit 1
    fi
  done
}

# In Compose the service reuses postgres.env, so fall back to its variable names.
: "${PGUSER:=${POSTGRES_USER:-}}"
: "${PGPASSWORD:=${POSTGRES_PASSWORD:-}}"
: "${PGDATABASE:=${POSTGRES_DB:-}}"
export PGUSER PGPASSWORD PGDATABASE

require PGHOST PGUSER PGPASSWORD PGDATABASE BACKUP_AGE_RECIPIENT \
  BACKUP_R2_ENDPOINT BACKUP_R2_BUCKET BACKUP_R2_ACCESS_KEY_ID \
  BACKUP_R2_SECRET_ACCESS_KEY

export RCLONE_CONFIG_R2_TYPE=s3
export RCLONE_CONFIG_R2_PROVIDER=Cloudflare
export RCLONE_CONFIG_R2_ACCESS_KEY_ID="$BACKUP_R2_ACCESS_KEY_ID"
export RCLONE_CONFIG_R2_SECRET_ACCESS_KEY="$BACKUP_R2_SECRET_ACCESS_KEY"
export RCLONE_CONFIG_R2_ENDPOINT="$BACKUP_R2_ENDPOINT"

prefix="${BACKUP_PREFIX:-vetcare}"
path="${BACKUP_PATH:-backups}"
retention_days="${BACKUP_RETENTION_DAYS:-30}"

if [[ ! "$retention_days" =~ ^[0-9]+$ ]]; then
  echo "backup: BACKUP_RETENTION_DAYS must be a non-negative integer" >&2
  exit 1
fi

stamp="$(date -u +%Y%m%dT%H%M%SZ)"
object="${prefix}-${stamp}.dump.age"

work_dir="$(mktemp -d)"
trap 'rm -rf "$work_dir"' EXIT

# Custom-format pg_dump compresses while streaming; encrypt before the file
# leaves the container. The VPS only holds the age public key.
pg_dump --format=custom --no-owner --no-privileges --no-password \
  | age --encrypt --recipient "$BACKUP_AGE_RECIPIENT" --output "$work_dir/$object"

if [[ ! -s "$work_dir/$object" ]]; then
  echo "backup: encrypted dump is empty" >&2
  exit 1
fi

remote="r2:${BACKUP_R2_BUCKET}/${path}/${object}"
rclone copyto --s3-no-check-bucket "$work_dir/$object" "$remote"
echo "backup: uploaded $remote"

if (( retention_days > 0 )); then
  rclone delete --s3-no-check-bucket --min-age "${retention_days}d" \
    "r2:${BACKUP_R2_BUCKET}/${path}/"
fi
