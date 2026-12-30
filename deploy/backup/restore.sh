#!/usr/bin/env bash
set -euo pipefail

if [[ $# -ne 1 ]]; then
  echo "usage: restore.sh <backup-object-name-or-local-file>" >&2
  exit 2
fi

require() {
  local name
  for name in "$@"; do
    if [[ -z "${!name:-}" ]]; then
      echo "restore: $name is required" >&2
      exit 1
    fi
  done
}

# In Compose the service reuses postgres.env, so fall back to its variable names.
: "${PGUSER:=${POSTGRES_USER:-}}"
: "${PGPASSWORD:=${POSTGRES_PASSWORD:-}}"
: "${PGDATABASE:=${POSTGRES_DB:-}}"
export PGUSER PGPASSWORD PGDATABASE

require PGHOST PGUSER PGPASSWORD PGDATABASE BACKUP_AGE_IDENTITY

backup_name="$1"
source_file="$backup_name"

# A relative name that is not mounted locally is fetched from the environment's
# R2 backup bucket.
if [[ "$source_file" != /* && ! -f "$source_file" ]]; then
  # R2 object arguments are plain file names; reject traversal, path
  # separators and option-like values before touching the local filesystem.
  if [[ "$backup_name" == *"/"* || "$backup_name" == *".."* || "$backup_name" == -* ]]; then
    echo "restore: backup object name must be a plain file name" >&2
    exit 2
  fi
  require BACKUP_R2_ENDPOINT BACKUP_R2_BUCKET BACKUP_R2_ACCESS_KEY_ID \
    BACKUP_R2_SECRET_ACCESS_KEY
  export RCLONE_CONFIG_R2_TYPE=s3
  export RCLONE_CONFIG_R2_PROVIDER=Cloudflare
  export RCLONE_CONFIG_R2_ACCESS_KEY_ID="$BACKUP_R2_ACCESS_KEY_ID"
  export RCLONE_CONFIG_R2_SECRET_ACCESS_KEY="$BACKUP_R2_SECRET_ACCESS_KEY"
  export RCLONE_CONFIG_R2_ENDPOINT="$BACKUP_R2_ENDPOINT"

  path="${BACKUP_PATH:-backups}"
  tmp_dir="$(mktemp -d)"
  trap 'rm -rf "$tmp_dir"' EXIT
  source_file="$tmp_dir/$backup_name"
  rclone copyto --s3-no-check-bucket \
    "r2:${BACKUP_R2_BUCKET}/${path}/${backup_name}" "$source_file"
fi

if [[ ! -f "$source_file" ]]; then
  echo "restore: $backup_name is neither a local file nor an R2 object" >&2
  exit 1
fi
if [[ ! -f "$BACKUP_AGE_IDENTITY" ]]; then
  echo "restore: BACKUP_AGE_IDENTITY must point to the age identity file" >&2
  exit 1
fi

age --decrypt --identity "$BACKUP_AGE_IDENTITY" "$source_file" \
  | pg_restore --clean --if-exists --no-owner --no-privileges \
      --single-transaction --no-password --dbname "$PGDATABASE"
echo "restore: restored $backup_name into $PGDATABASE"
