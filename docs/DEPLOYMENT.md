# Deployment runbook

How the VetCare cloud tier is packaged and operated. Decisions are recorded in
[ADR-0050](decisions/0050-cloud-topology-and-environments.md); this document is
the operator procedure.

## Topology

One VPS runs Docker Compose with two independent projects on the same host:

| Project | Environment | API domain | Database volume | R2 media bucket | R2 backup bucket |
|---|---|---|---|---|---|
| `vetcare-staging` | `staging` | `api.staging.<domain>` | `vetcare-staging_pgdata` | `vetcare-staging-media` | `vetcare-staging-backups` |
| `vetcare-prod` | `production` | `api.prod.<domain>` | `vetcare-prod_pgdata` | `vetcare-prod-media` | `vetcare-prod-backups` |

Each project (`deploy/compose.yaml`) contains:

- `api` — the Rust API and admin CLI image (`vetcare-api`, `vetcare-admin`).
- `postgres` — PostgreSQL 18 on the private Compose network; **no host port**.
- `cloudflared` — an outbound Cloudflare Tunnel connector; the only path in.
- `migrate`, `admin`, `backup` — one-shot tools behind the `tools` profile.

No inbound ports are opened on the VPS (except SSH for administration). The
web app is a static build served through Cloudflare Pages or the same tunnel;
its origin is listed explicitly in the API's `CORS_ALLOWED_ORIGINS`.
`apps/web/public/_headers` ships the CSP and security headers for Cloudflare
Pages (copied into `dist/` by Vite); keep it enabled in production.

Security checks run in CI and locally: `pnpm audit --prod --audit-level high`,
`cargo audit`, and `semgrep scan --config semgrep.yml` (plus the registry
`p/secrets` ruleset). See [`SECURITY.md`](SECURITY.md) and
[`TOOLING.md`](TOOLING.md) for the controls, threat model and commands.
The full staging pilot and promotion checklist is [`GO-LIVE.md`](GO-LIVE.md).

Secrets live only in `deploy/env/<env>/*.env` on the VPS (ignored by Git and
excluded from the Docker build context). Images are built from this repo and
tagged by commit; staging and production run the same tag once promoted.

## Images

CI builds both images on every pull request and push:

- `Dockerfile` → API runtime image containing `vetcare-api` and
  `vetcare-admin` (non-root user, `/healthz` healthcheck).
- `deploy/backup/Dockerfile` → PostgreSQL 18 client with `age` and `rclone`
  for encrypted backups and restores.

Build and publish a commit-tagged pair to your registry (GHCR example):

```bash
SHA="$(git rev-parse HEAD)"
docker build -t "ghcr.io/your-org/vetcare-api:$SHA" .
docker build -t "ghcr.io/your-org/vetcare-backup:$SHA" deploy/backup
docker push "ghcr.io/your-org/vetcare-api:$SHA"
docker push "ghcr.io/your-org/vetcare-backup:$SHA"
```

Use the same two tags for staging and production. Never rebuild for production;
promote the tag that passed staging.

## One-time Cloudflare and VPS setup

### 1. VPS prerequisites

- Docker Engine with the Compose plugin, SSH key-only login, host firewall
  allowing only SSH (no 80/443).
- Check out the deployment files at `/opt/vetcare` (for example a shallow clone
  of the repo) and run commands from there.
- Keep `deploy/env/` readable only by root: `chmod 700 deploy/env` and
  `chmod 600 deploy/env/*/*.env`.

### 2. Cloudflare R2

For **each** environment:

1. Create two private buckets: `vetcare-<env>-media` and
   `vetcare-<env>-backups`. Leave public access disabled.
2. Create two R2 API tokens scoped to that environment:
   - one with Object Read & Write on the media bucket (API `S3_*` values);
   - one with Object Read & Write on the backup bucket (`BACKUP_R2_*` values).
3. On the **media** bucket add a CORS policy allowing the web origin to upload
   and read through presigned URLs:

   ```json
   [
     {
       "AllowedOrigins": ["https://staging.example.com"],
       "AllowedMethods": ["PUT", "GET", "HEAD"],
       "AllowedHeaders": ["*"],
       "ExposeHeaders": ["ETag"],
       "MaxAgeSeconds": 3600
     }
   ]
   ```

4. On the **backup** bucket add a lifecycle rule deleting objects under
   `backups/` after 90 days as a backstop to the backup job's own retention
   (`BACKUP_RETENTION_DAYS`, default 30 days).

### 3. Backup encryption key

Generate an age keypair on the operator machine (not on the VPS):

```bash
age-keygen -o vetcare-backup-age-identity.txt
```

- Put the printed `age1...` **public** key in `BACKUP_AGE_RECIPIENT` in each
  environment's `backup.env`. The VPS cannot decrypt backups with it.
- Keep `vetcare-backup-age-identity.txt` offline (password manager / secure
  backup). It is only mounted temporarily to run a restore.

### 4. Cloudflare Tunnel and DNS

For **each** environment create a remotely managed tunnel and a public
hostname:

1. Zero Trust → Networks → Tunnels → Create tunnel (`vetcare-staging`,
   `vetcare-prod`); copy its token into `deploy/env/<env>/tunnel.env`.
2. Add a public hostname: `api.staging.<domain>` (or `api.prod.<domain>`) with
   service `http://api:8787`. Cloudflare creates the proxied DNS record and
   terminates TLS; the origin speaks HTTP only inside the Compose network.
3. Do not configure any other ingress. The API is not published on the host.

### 5. Environment files

For each environment copy the templates and fill in real values:

```bash
cd /opt/vetcare
for f in api postgres backup compose tunnel; do
  cp "deploy/env/<env>/$f.env.example" "deploy/env/<env>/$f.env"
done
chmod 600 deploy/env/<env>/*.env
```

- `compose.env`: `DEPLOY_ENV` and the commit-tagged `API_IMAGE` /
  `BACKUP_IMAGE`.
- `api.env`: `APP_ENV` (`staging` or `production`), `DATABASE_URL`,
  `CORS_ALLOWED_ORIGINS`, R2 media bucket and credentials. The templates set
  `TRUST_PROXY_HEADERS=true` because cloudflared is the only ingress and its
  `CF-Connecting-IP` / `X-Forwarded-For` headers are accepted only from an
  internal peer.
- `postgres.env`: database user, password and name. The password in
  `DATABASE_URL` must match `POSTGRES_PASSWORD` (use URL-safe characters).
  Changing `POSTGRES_PASSWORD` after first initialisation does not change the
  database role password; update both and alter the role if rotating.
- `backup.env`: age recipient, backup bucket credentials, prefix, retention.
- `tunnel.env`: tunnel token.

An environment with `APP_ENV=staging|production` refuses to start with missing
`DATABASE_URL`, wildcard/missing `CORS_ALLOWED_ORIGINS`, or missing `S3_*`
values.

### 6. First deployment

Define a shell helper in the runbook examples:

```bash
dc() {
  docker compose -p "vetcare-$1" \
    --env-file "deploy/env/$1/compose.env" \
    -f deploy/compose.yaml "${@:2}"
}
```

Then bring up the stack explicitly (never auto-migrate in production):

```bash
# 1. Fetch images referenced in compose.env.
dc staging pull

# 2. Start PostgreSQL first; the API waits until migrations have run.
dc staging up -d postgres

# 3. Apply migrations before the new API serves traffic.
dc staging --profile tools run --rm migrate

# 4. Start (or recreate) the remaining services.
dc staging up -d

# 5. Check liveness and database readiness through the public hostname.
curl -fsS https://api.staging.<domain>/healthz
curl -fsS https://api.staging.<domain>/readyz
```

Create the clinic and its one-time enrolment token with the admin CLI:

```bash
dc staging --profile tools run --rm admin create-clinic "Clinic name"
```

Other operator commands:

```bash
dc <env> --profile tools run --rm admin list-devices <clinic-id>
dc <env> --profile tools run --rm admin rotate-enrolment-token <clinic-id>
dc <env> --profile tools run --rm admin sweep-pending-media 24
```

Store the printed enrolment token safely; only its hash is kept in the
database. Repeat the whole procedure for `prod` when promoting.

## Deploying a new commit tag

1. Build and publish the new commit-tagged image pair (above).
2. Point `API_IMAGE` and `BACKUP_IMAGE` in the target environment's
   `compose.env` at the new tag.
3. Run the same sequence on staging:

   ```bash
   dc staging pull
   dc staging --profile tools run --rm migrate
   dc staging up -d
   dc staging ps
   curl -fsS https://api.staging.<domain>/healthz
   curl -fsS https://api.staging.<domain>/readyz
   ```

   There is a short restart window while containers are recreated
   (blue/green is out of scope by decision). Migrations should stay additive
   and compatible with the previous API version, because the old container is
   still serving while `migrate` runs and until `up -d` replaces it.

4. Run the staging checks, then deploy **the same tag** to production by
   repeating steps 2–3 with `prod`.

## Backups

Capacity, retention and point-in-time recovery planning live in
[`SCALE-AND-RESILIENCE.md`](SCALE-AND-RESILIENCE.md). The current backup
mechanism and restore runbook are below.

`deploy/backup/backup.sh` runs `pg_dump --format=custom`, encrypts the stream
with the age recipient before it touches disk, uploads it to the
environment's R2 backup bucket under `backups/`, and removes objects older
than `BACKUP_RETENTION_DAYS`. The VPS never holds the decryption key.

Schedule one backup per environment per day with cron (or a systemd timer):

```cron
# /etc/cron.d/vetcare-backup
17 3 * * * root cd /opt/vetcare && docker compose -p vetcare-prod --env-file deploy/env/prod/compose.env -f deploy/compose.yaml --profile tools run --rm backup >> /var/log/vetcare-backup.log 2>&1
47 3 * * * root cd /opt/vetcare && docker compose -p vetcare-staging --env-file deploy/env/staging/compose.env -f deploy/compose.yaml --profile tools run --rm backup >> /var/log/vetcare-backup.log 2>&1
```

Check the log and confirm new objects exist in the R2 backup bucket
periodically. The API stores attachment bytes in R2 media buckets; database
backups restore the metadata and object keys, so **do not delete media
buckets** during a database restore.

## Restore runbook

Restores always use the same backup image. The age identity is mounted
read-only into the one-shot container for the duration of the restore and is
removed from the VPS afterwards. If the backup name is not an absolute path,
`restore.sh` downloads it from that environment's R2 backup bucket.

### Restore drill (staging, before every go-live change)

Run a drill into a scratch database without touching live data:

```bash
# 1. Pick the latest backup object name from the R2 bucket.
#    Example: vetcare-staging-20261229T031700Z.dump.age

# 2. Create an empty scratch database in the running PostgreSQL container.
dc staging exec postgres sh -c 'createdb -U "$POSTGRES_USER" vetcare_restore'

# 3. Copy the age identity to the VPS temporarily (chmod 600), then restore.
dc staging --profile tools run --rm \
  -e PGDATABASE=vetcare_restore \
  -v /root/vetcare-backup-age-identity.txt:/run/secrets/age-identity.txt:ro \
  -e BACKUP_AGE_IDENTITY=/run/secrets/age-identity.txt \
  backup /usr/local/bin/restore.sh vetcare-staging-20261229T031700Z.dump.age

# 4. Verify migrations and clinical row counts.
dc staging exec postgres sh -c 'psql -U "$POSTGRES_USER" -d vetcare_restore -c "SELECT version, success FROM _sqlx_migrations ORDER BY version; SELECT count(*) AS clinics FROM clinics; SELECT count(*) AS visits FROM visits;"'

# 5. Drop the scratch database and delete the temporary identity from the VPS.
dc staging exec postgres sh -c 'dropdb -U "$POSTGRES_USER" --force vetcare_restore'
rm -f /root/vetcare-backup-age-identity.txt
```

Record the backup timestamp and row counts in the pilot log.

### Disaster recovery (lost or corrupted database)

```bash
# 1. Stop API writes and tunnel ingress.
dc prod stop api cloudflared

# 2. Recreate an empty database in the existing PostgreSQL volume.
dc prod exec postgres sh -c \
  'dropdb -U "$POSTGRES_USER" --force --if-exists "$POSTGRES_DB" && createdb -U "$POSTGRES_USER" "$POSTGRES_DB"'

# 3. Restore the chosen backup (identity copied temporarily to the VPS).
dc prod --profile tools run --rm \
  -v /root/vetcare-backup-age-identity.txt:/run/secrets/age-identity.txt:ro \
  -e BACKUP_AGE_IDENTITY=/run/secrets/age-identity.txt \
  backup /usr/local/bin/restore.sh vetcare-prod-20261229T031700Z.dump.age

# 4. Start the API and tunnel again and verify readiness.
dc prod up -d api cloudflared
curl -fsS https://api.prod.<domain>/readyz

# 5. Remove the temporary identity from the VPS.
rm -f /root/vetcare-backup-age-identity.txt
```

Device tokens and clinic enrolment hashes are stored in the database, so they
continue to work after the restore. If the PostgreSQL volume itself is lost,
recreate the project (`dc <env> up -d postgres`) which initialises a fresh
volume from `postgres.env`, then run the restore steps above. The media bucket
is separate and must already exist with the clinic-scoped objects.

## Operations

- **Logs:** structured logs go to stdout with request ids; `docker compose
  logs -f api` (json-file rotation 10 MiB × 3 per service). Do not paste
  secret-bearing env files into tickets or chat.
- **Health:** `/healthz` is liveness with no dependencies; `/readyz` performs
  a database round-trip. The container healthcheck uses `/healthz`.
- **Device offboarding:** revoke a device with `DELETE /v1/devices/{id}`
  (authenticated as a clinic device) or rotate the clinic's enrolment token
  with the admin CLI; existing devices remain valid until revoked.
- **Secrets rotation:** update `api.env` and recreate `api` for R2 keys;
  rotate database passwords in `postgres.env` and `api.env` together; rotate a
  clinic enrolment token with `admin rotate-enrolment-token`.
- **Sweep pending media:** `admin sweep-pending-media [hours]` removes stale
  pending attachment rows and prints their storage keys for R2 cleanup.
- **Upgrades:** patch the VPS OS, Docker Engine and base images; rebuild and
  promote a new commit tag through staging.
- **Security headers:** API responses are `Cache-Control: no-store` with
  `nosniff`/`DENY`/`no-referrer`/HSTS; the static web app ships its CSP in
  `apps/web/public/_headers` (Vite copies it into `dist/` for Cloudflare
  Pages).
- **Tool hardening:** `api`, `migrate`, `admin` and `backup` run read-only
  with all capabilities dropped and `no-new-privileges`; PostgreSQL is on the
  private network only.
- **Security checks:** CI runs `pnpm audit --prod --audit-level high`,
  `cargo audit` and Semgrep (`semgrep.yml` + registry secrets rules); see
  [`SECURITY.md`](SECURITY.md) and [`TOOLING.md`](TOOLING.md).
- **Staging validation:** run the Phase 5 checks in [`GO-LIVE.md`](GO-LIVE.md)
  before promoting the same image tag to production.
