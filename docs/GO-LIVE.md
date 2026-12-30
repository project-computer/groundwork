# Go-live validation (Phase 5)

See also [`SCALE-AND-RESILIENCE.md`](SCALE-AND-RESILIENCE.md) for the risk
register, backup/DR tiers and the incremental rollout gates.

Run every check on **staging** against the commit-tagged images before
promoting the identical tag to production. The deployment steps and operator
commands are in [`DEPLOYMENT.md`](DEPLOYMENT.md). Record timestamps, image tag,
backup names and row counts in the pilot log.

## 1. Pre-flight

- [ ] Staging images pulled from the registry by commit tag; `compose config`
      validates with `deploy/env/staging/*.env`.
- [ ] `dc staging --profile tools run --rm migrate` reports success and the
      API containers are healthy (`/healthz`, `/readyz` via the staging domain).
- [ ] API security headers present on `/healthz` and `/readyz`
      (`cache-control: no-store`, `x-content-type-options: nosniff`,
      `x-frame-options: DENY`, `referrer-policy: no-referrer`).
- [ ] Web build deployed to Cloudflare Pages with `apps/web/public/_headers`
      active; response shows the CSP and HSTS headers.
- [ ] R2 media bucket CORS allows only the staging web origin; both media and
      backup buckets are private.
- [ ] `deploy/env` is root-only; no secrets in Git history or image layers.
- [ ] CI green for the tag: typecheck, lint, Knip, Semgrep, `pnpm audit`,
      `cargo fmt/clippy/audit/test`, image builds.
- [ ] Clinic created with `admin create-clinic` and enrolment token stored in a
      password manager.

## 2. Clinical core pilot (staging)

- [ ] Web: enrol the browser with the enrolment token; a device token (not the
      enrolment token) appears in `vetcare:sync:config:v1` and in Settings →
      Devices.
- [ ] Web: register an owner + patient; changes leave the outbox and appear in
      the device's sync status as Up to date.
- [ ] Web: edit a Draft Visit offline (DevTools offline / stop tunnel), confirm
      the local save banner; reconnect and confirm the outbox drains and the
      visit/pull cursor advances.
- [ ] Second web profile (or mobile device) enrols with the same clinic token,
      pulls the same clinical records, and edits a different draft visit.
- [ ] Finalize a visit on device A; device B pulls the locked visit and cannot
      edit it. On device B, add an amendment (reason + correction); device A
      pulls the amendment and both devices show it read-only.
- [ ] Attempt a stale field edit on a finalized visit (e.g. queue while offline);
      the server rejects with `VISIT_LOCKED`, the Needs review banner appears,
      and dismissing it clears the notice without losing other edits.
- [ ] Attachments: add a photo and a PDF document (patient-level and
      visit-linked). Verify presign → direct R2 PUT → confirm, pending/uploaded
      states, and viewing/previewing from the other device through a presigned
      GET URL.
- [ ] Mid-upload drop: start a large document upload, cut the network (or
      invalidate the presigned URL), verify the attachment shows Upload failed
      and retries succeed after reconnect without duplicating the row.
- [ ] Mobile: enrol with the enrolment token, confirm the token is in the OS
      keychain/keystore (not SQLite), scan a visit QR, capture a photo and a
      voice note, and upload from the Uploads tab. Repeat with a network cut
      mid-upload; confirm the queued row retries.
- [ ] Revoke a device from another device's Settings → Devices; confirm the
      revoked device returns to the reconnect flow on its next sync or API call
      (`401`), and cannot upload or read further.
- [ ] Turn off sync on a browser; local records remain and the UI stops
      talking to the server. Re-enrol as a new device; snapshot sync recovers
      the clinic copy.
- [ ] Confirm pharmacy/billing screens remain local-only and show no sync
      controls.

## 3. Backup, restore and recovery drill

- [ ] Run a manual backup (`dc staging --profile tools run --rm backup`) and
      confirm a new `vetcare-staging-*.dump.age` object exists in the backup
      bucket; confirm the VPS only has the age public key.
- [ ] Execute the **restore drill** in `DEPLOYMENT.md` into the scratch
      `vetcare_restore` database; verify `_sqlx_migrations`, clinic/device row
      counts and a sample visit/attachment row; drop the scratch database and
      remove the temporary identity file from the VPS.
- [ ] Confirm backup retention removes objects older than
      `BACKUP_RETENTION_DAYS` (R2 lifecycle rule as backstop).
- [ ] Confirm device tokens and clinic enrolment hashes still work after the
      scratch restore (they are in the database).
- [ ] Document disaster recovery: stop API/cloudflared, recreate DB, restore
      chosen object, start services, verify `/readyz` and media bucket intact.

## 4. Operations and alerts

- [ ] `/healthz` liveness and `/readyz` database readiness are monitored (or
      polled by an external uptime check through the staging tunnel).
- [ ] `docker compose logs api` shows request ids, no tokens or secrets; log
      rotation is bounded (`10m × 3`).
- [ ] Host cron/systemd timer for daily backups is installed and a test run is
      logged; backup failures are visible in the log/alert path.
- [ ] Disk usage, container health and R2 bucket growth are checked weekly
      during the pilot.
- [ ] `admin sweep-pending-media 24` cleans abandoned pending rows; R2 objects
      referenced by its printed storage keys are removed per runbook.

## 5. Promotion

- [ ] No open findings in the pilot log; any waiver is written down with an
      owner and expiry.
- [ ] Point production `compose.env` at the **same** image tags that passed
      staging; run `migrate` then `up -d` for `vetcare-prod`; verify health and
      the production domain.
- [ ] Create the production clinic with `admin create-clinic`, enrol devices,
      and smoke-test one owner/patient/visit/amendment/attachment flow.
- [ ] Record the promoted tag and production backup name in the release log;
      keep the previous tag available for rollback.
