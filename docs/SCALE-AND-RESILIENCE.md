# Scale, recovery and production readiness

Planning document for capacity, database bottlenecks, backup/disaster recovery,
production risk and incremental rollout. It complements
[`DEPLOYMENT.md`](DEPLOYMENT.md) (how to run the stack today),
[`GO-LIVE.md`](GO-LIVE.md) (pre-promotion checklist) and
[`SECURITY.md`](SECURITY.md) (threat model).

Status markers: **implemented** = in the codebase; **planned** = requires the
trigger or phase described below. Numbers in the capacity section are planning
assumptions to validate with a staging load test, not measured guarantees.

## 1. Current shape

| Layer | Today | Scaling note |
|---|---|---|
| Clients | Web PWA (React/Vite, local-first IndexedDB + localStorage outbox), Expo mobile (SQLite upload queue), hotel back office (local API) | Offline reads/writes continue during server outages; sync resumes later |
| Edge | Cloudflare Pages (static web), Cloudflare Tunnel (API ingress) | TLS/edge protection handled by Cloudflare |
| API | One Rust/Axum container per environment (`apps/api`), 2 MiB body limit, 30 s request timeout | Stateless except in-memory rate limits; can add replicas |
| Database | One PostgreSQL 18 instance per environment; `DB_MAX_CONNECTIONS=10` per API container | Shared bottleneck for all clinics; per-clinic advisory lock serializes writes |
| Media | Private Cloudflare R2 bucket, short-lived presigned PUT/GET | Durable object storage, separate lifecycle from PostgreSQL |
| Backup | Daily `pg_dump --format=custom` -> `age` encryption -> R2 (30 days) | Manual restore; RPO up to 24 h, RTO ~1-2 h |
| Hotel | Separate `apps/hotel-api` + PostgreSQL database (not in cloud Compose) | No authentication yet; loopback bind guard only |

Sync contract: `POST /v1/sync/push` accepts at most 200 idempotent mutations;
`GET /v1/sync/pull` returns at most 1,000 change-log rows per request plus the
entities referenced by them. Every write is scoped by `clinic_id`.

## 2. Bottleneck analysis and capacity model

### 2.1 Write path (the first bottleneck)

Every push batch touched `lock_clinic` (`pg_advisory_xact_lock`) once per
mutation, opened a separate transaction and committed per mutation. A 200-row
batch meant 200 commits and 200 lock acquisitions, and concurrent devices for
the same clinic interleaved between rows.

**Fixed (performance migration):** the batch now runs in one transaction with
one clinic advisory lock and a savepoint per mutation (so a rejected/locked
visit rolls back only that mutation). This cuts commit/fsync count and lock
round-trips from N to 1 per batch while preserving per-mutation results and
deduplication. The per-clinic advisory lock still serializes writers for one
clinic; different clinics write in parallel. Keep batches at or below 200 and
keep a single batch comfortably under the 30 s request timeout.

A mutation currently writes roughly: one `processed_mutations` row, one
entity UPSERT (plus visit touch for child rows), and one `change_log` row.
That is ~2-4 rows per mutation (more for visit touches):

| Clinic workload (assumption) | Mutations/day | Rows/day (est.) | Rows/year (est.) |
|---|---|---|---|
| Pilot clinic: 20 visits/day x ~25 mutations | ~500 | ~1.5k | ~0.5M |
| 10 clinics | ~5k | ~15k | ~5.5M |
| 100 clinics | ~50k | ~150k | ~55M |
| 1000 clinics | ~500k | ~1.5M | ~550M |

At 100+ clinics, `processed_mutations`, `change_log` and `audit_events` growth
(no retention yet) becomes the dominant database cost. Media grows separately
in R2: e.g. 1,000 photos/day x 1.5 MiB average = ~1.5 GiB/day, ~550 GiB/year
before lifecycle policies.

### 2.2 Read path and indexes

| Hot query | Access path / index | Status |
|---|---|---|
| `GET /v1/sync/pull` change scan | `change_log (clinic_id, seq)` + PK `seq` | existing |
| Pull entity fetch (7 tables) | `clinic_id = $1 AND id = ANY($2)` uses primary key on `id` | existing; 7 parallel-able queries |
| `GET /v1/patients?query=` | `patients.name ILIKE '%q%'` / `clients.full_name ILIKE '%q%'` with escaped wildcards, joined and ordered by `p.updated_at DESC LIMIT 100` | trigram GIN evaluated and skipped (see note); uses `patients_clinic_updated_idx` for common terms |
| `GET /v1/visits?status=...` | `(clinic_id, status, updated_at DESC)` | new composite index `visits_clinic_status_updated_idx` in `0004_performance.sql` |
| `GET /v1/visits` (unfiltered) | `visits (clinic_id, updated_at DESC)` | existing `visits_clinic_updated_idx` |
| Device auth | `devices.token_hash` unique index, `last_seen_at` update per call | existing |
| Clinic enrolment | lookup on `clinics.enrolment_token_hash` | new partial index `clinics_enrolment_token_hash_idx` in `0004_performance.sql` |
| Pending media sweep | delete pending rows by `updated_at` | new partial index `visit_attachments_pending_updated_idx` in `0004_performance.sql` |
| Dedupe-log age/audit | `processed_mutations (clinic_id, processed_at)` | new index in `0004_performance.sql` (also supports future pruning) |
| Audit list / change feed | `audit_events (clinic_id, created_at)`, `change_log (clinic_id, seq)` | existing |

**Search note (measured on PostgreSQL 18):** `pg_trgm` 1.6 is available and a
direct `patients.name ILIKE '%term%'` uses a GIN trigram index (~0.06 ms vs
~40 ms sequential scan at 20k seeded rows). However the real list query ORs
`p.name ILIKE` with `c.full_name ILIKE` across a join and orders by
`p.updated_at DESC LIMIT 100`; the planner keeps the backwards
`patients_clinic_updated_idx` scan for common terms and a hash join for rare
terms, so neither GIN index is used. A `UNION` rewrite did use the GIN indexes
(rare term ~1 ms) but regressed common searches (~23-28 ms) and needed an
extra `patients(client_id)` index, so the extension dependency and GIN write
overhead were skipped. Revisit only if search latency becomes a measured
problem (rare-term p95 >200 ms or >100k patients): rewrite the list as two
indexed branches, pre-create the `pg_trgm` GIN indexes and `patients(client_id)`
index with `CREATE INDEX CONCURRENTLY`, and keep the fast common-term path.

**Index migration note:** `0004_performance.sql` contains only additive,
`IF NOT EXISTS` indexes: `clinics_enrolment_token_hash_idx`,
`processed_mutations_clinic_processed_idx`,
`visit_attachments_pending_updated_idx` and
`visits_clinic_status_updated_idx`. On a large existing table in production,
creating an index inside a transactional migration blocks writes for its
duration; if tables exceed a few hundred thousand rows, pre-create the same
indexes with `CREATE INDEX CONCURRENTLY` during a maintenance window (outside
the migration transaction) before running migrate. No extension is required.

Operational checks to run monthly (or when p95 latency rises):

```sql
-- top statements by total time (requires pg_stat_statements)
SELECT calls, round(mean_exec_time::numeric, 2) AS mean_ms, query
FROM pg_stat_statements ORDER BY total_exec_time DESC LIMIT 15;

-- table and index sizes (watch change_log/processed_mutations/audit_events)
SELECT relname, pg_size_pretty(pg_total_relation_size(relid)) AS total
FROM pg_catalog.pg_statio_user_tables ORDER BY pg_total_relation_size(relid) DESC;

-- unused indexes (candidates for review, not blind deletion)
SELECT relname, indexrelname, idx_scan FROM pg_stat_user_indexes
WHERE idx_scan = 0 ORDER BY pg_relation_size(indexrelid) DESC;
```

### 2.3 Connection pool and server limits

- Pool defaults: `DB_MAX_CONNECTIONS=10` per API container. Keep
  `api replicas * DB_MAX_CONNECTIONS + backup/migrate/admin (<=3 each) < 80%`
  of PostgreSQL `max_connections` (default 100). Two API replicas fit easily;
  four would need PgBouncer or a larger PostgreSQL plan.
- Pool timeouts are set in both APIs: acquire timeout 5 s, idle timeout 5 min,
  max lifetime 30 min (so a saturated database fails requests quickly instead
  of queueing for 30 s).
- Current request timeout is 30 s and body limit 2 MiB; keep both bounded.
- If a second API replica is added, the in-memory rate limiter becomes
  per-replica: move counters to PostgreSQL or Redis at that point (the
  `TRUST_PROXY_HEADERS` + internal-peer rule remains valid behind Cloudflare
  Tunnel or an equivalent proxy).

### 2.4 Client-side cost

- Web persistence writes the whole clinic document to IndexedDB after a 400 ms
  debounce. That is simple and fast for a clinic document in the low MB range,
  but save CPU/IO grows linearly with document size. Keep an eye on
  `JSON.stringify(state).length` (log/sample in staging) and alert above
  ~2-3 MiB or if save latency exceeds ~150 ms; the next step is splitting
  large collections into per-entity stores or an entity-log layout.
- The sync outbox lives in `localStorage` (`vetcare:sync:outbox:v1`),
  stringified on each enqueue/update; browsers cap localStorage at ~5 MB.
  Batched updates now write once per drain batch, but a long offline period
  with thousands of queued mutations can hit quota. Planned: move the outbox
  to IndexedDB and add an outbox-size warning.
- Build size today is roughly 763 kB JS + 115 kB CSS before gzip for the main
  web bundle. Re-measure after feature work; lazy-load heavy secondary routes
  if first-load parse time becomes noticeable on low-end tablets.
- Mobile captures downscale photos before upload and stores the queue in
  SQLite; keep capture compression and upload retry backoff bounded.

### 2.5 Capacity triggers

| Signal | Watch threshold | First action |
|---|---|---|
| DB CPU sustained | >60% steady, >80% peak | add indexes/retention; then second API replica/PgBouncer; then read replica or cell split |
| `change_log` + `processed_mutations` rows | >5M rows/clinic DB or >5 GB | retention/archival plan (below) |
| p95 `POST /v1/sync/push` | >500 ms for typical batch | check lock waits/pool waits; reduce batch or add pool |
| Disk on VPS | >70% | archive WAL/logs, vertical disk, or move DB to managed service |
| Backup restore drill | >60 min or any failure | block release until fixed; move to PITR/managed backup |
| Single container restart causes outage | any planned maintenance gap | add second API replica and zero-downtime deploy |

### 2.6 Retention and archival (planned, needs product decision)

`change_log` cannot be blindly pruned: a device offline longer than the
retention window would miss changes. Safe sequence:

1. Record each device's last acknowledged pull cursor (new column or table).
2. Keep `change_log` rows newer than `min(cursor)` across active devices, or
   mark a device "needs full resync" and serve a fresh snapshot pull when it
   reconnects after retention expiry.
3. `processed_mutations` is a dedup log: prune rows older than the maximum
   supported offline retry window (for example 180 days) with a scheduled
   admin job; keep `(clinic_id, mutation_id)` PK for recent rows.
4. Export old `audit_events` and `change_log` partitions to encrypted R2
   objects before deletion if audit retention is required.

## 3. Backup and disaster recovery plan

### 3.1 Today (implemented baseline)

- **What:** daily logical backup via `deploy/backup/backup.sh`: custom-format
  `pg_dump` piped through `age` encryption, uploaded to per-environment R2
  bucket, retention 30 days. Restore through `restore.sh` (see
  `DEPLOYMENT.md`).
- **RPO / RTO:** up to 24 hours of lost writes; restore typically under 1-2
  hours including key handling and verification.
- **Media:** R2 media bucket is durable but **not** included in the database
  dump; DB restore depends on the media bucket/objects still existing.
- **Gaps:** single age identity, manual restore (not automatically verified),
  backup failure only visible in cron log, R2 versioning not enabled by
  default, browser-local pharmacy/hotel data is outside this backup.

### 3.2 Phase 1: harden the existing backup (no database redesign)

Target: RPO 24 h, RTO <= 1 h, every backup verified.

1. Enable R2 object versioning on backup and media buckets; keep lifecycle
   rules for old versions. Copy backups to a second bucket (or second
   provider/account) so one credential or bucket deletion cannot remove both.
2. Add a backup job result check (cron/systemd `OnFailure` alert or a small
   heartbeat object checked by an uptime monitor). A day without a new
   `vetcare-<env>-*.dump.age` object is an incident.
3. Run a **weekly automated restore check** into a scratch database in staging
   and record: `_sqlx_migrations` success, clinic/device/visit row counts, and
   a sample attachment metadata row. Delete the scratch DB after verification.
   Run a full production restore drill quarterly.
4. Keep two offline copies of the age identity under separate custodians
   (password manager + sealed offline medium); never store the identity on the
   VPS except temporarily during a restore. Rotate R2 API tokens per
   environment and per purpose (media vs backup).
5. Take an on-demand backup immediately before every migration and record its
   object name in the release log.
6. Extend retention: 35 days daily + 12 monthly archives (or equivalent R2
   lifecycle) if the clinic contract requires year-over-year records.

### 3.3 Phase 2: point-in-time recovery and HA (when >1 clinic or paid SLA)

| Tier | Backup / replication | RPO | RTO | Cost driver |
|---|---|---|---|---|
| Current | daily logical dump -> age -> R2 | <=24 h | 1-2 h | R2 storage + dump compute |
| Phase 1 | versioned R2 + offsite copy + verified restore | <=24 h | <=1 h | small extra R2 |
| Phase 2 | WAL-G/pgBackRest continuous WAL to separate R2 bucket + daily full + 7-day PITR window | ~5 min | 30-60 min | WAL storage + egress/requests |
| Phase 3 | streaming hot standby replica (or managed HA PostgreSQL) + PITR | seconds | 5-15 min | second instance/VPS/DB plan |

Phase 2 design decisions:

- **WAL archive:** PostgreSQL `archive_command`/`archive_library` ships WAL
  segments to a dedicated encrypted backup bucket (age or SSE-KMS, least
  privilege credentials). Keep WAL on a different credential/account from the
  database host; enable object lock/immutability where available.
- **Media consistency:** turn on R2 versioning and scheduled cross-bucket copy
  for the media bucket. A database restore at time T needs attachment metadata
  from the dump plus media objects that existed at T (R2 versioning allows
  restoring deleted/overwritten objects).
- **Restore test cadence:** monthly staging PITR to a timestamp 15 minutes
  before a known test write, verify the test write is absent/present as
  expected, and document results.
- **Failover runbook:** promote standby (or point managed DB at restored
  volume), recreate/repoint API containers, verify `/readyz`, device tokens
  work from the restored DB (no client re-enrolment needed), media GET works,
  then re-enable writes. Keep tunnel/API stopped during restore to prevent
  split-brain writes.

### 3.4 Failure matrix

| Failure | Impact | Recovery |
|---|---|---|
| Bad API deploy | 5xx / request errors | redeploy previous commit tag; DB unchanged unless migration ran |
| Bad migration | schema/data issue | stop API, restore pre-migration dump or PITR, roll forward fixed migration; migrations are forward-only |
| Corrupted/lost database volume | all cloud data lost since last backup | recreate volume, restore latest dump -> PITR when Phase 2 exists; media bucket untouched |
| Accidental row deletion / bad clinic edit | wrong clinical data | PITR to before event (Phase 2) or latest logical backup; local device copies may still hold pre-edit state |
| Lost R2 media credentials | uploads/downloads fail | rotate scoped token; DB unaffected |
| Lost age identity | backups unreadable | restore from second custodian copy; without it backups are unrecoverable |
| R2 region/provider outage | sync/media degraded | local-first clients keep working offline; fail over to replica/copy if Phase 2/3 |
| Device lost/stolen | clinic data exposure on that device | revoke device (`DELETE /v1/devices/{id}`), rotate enrolment token if needed |

## 4. Production risk register

Likelihood/impact are H/M/L before mitigation. "Trigger" is the event that
forces action.

| # | Risk | L / I | Current mitigation / status | Trigger / next action |
|---|---|---|---|---|
| R1 | Single API container + single VPS = no HA | M / H | restart policy, tagged rollback, health checks | maintenance gap or SLA >99.5%: add second replica + LB |
| R2 | `hotel-api` has no authentication/authorization | M / H | loopback bind refused unless `ALLOW_PUBLIC_BIND=1`; behind trusted proxy only | before any shared/multi-user hotel deployment: device auth or Cloudflare Access |
| R3 | Browser device token in localStorage; XSS/device theft | L / H | strict CSP, no HTML sinks, revocable devices, HTTPS-only enrolment | CSP regression or dependency compromise: shorten token lifetime/refresh, re-evaluate cookie BFF |
| R4 | Pharmacy/billing data is local-only and not covered by cloud or web backup (only a compliance JSON export exists) | M / H | delivery stays local by design; separate pharmacy document in IndexedDB | first clinic relying on pharmacy records: include pharmacy in full backup or cloud sync |
| R5 | Hotel data/hotel DB not covered by `deploy/backup` | M / H | separate local dev/backoffice scope | before production hotel usage: add hotel backup + auth + hosting plan |
| R6 | Presigned PUT not bound to length/checksum | M / M | confirm HEAD enforces 1-100 MiB; MIME allowlist; authenticated device only | storage abuse/cost spike: store expected size/hash and enforce at presign/confirm |
| R7 | Unbounded `change_log` / `processed_mutations` / `audit_events` | H / M | indexes added; monitoring queries in this doc | >5M rows or >5 GB: implement retention with device cursors (§2.6) |
| R8 | Backup corruption/loss or untested restore | M / H | daily encrypted dump + 30d retention + runbook | Phase 1 backup alerts, weekly restore check, offsite copy, versioning |
| R9 | Single age key custodian | L / H | key kept offline off VPS | second custodian copy + annual key rotation/restore test |
| R10 | In-memory rate limits reset on restart and per replica; single-process state | M / L | internal-peer + proxy-header guard, oldest-key eviction | when adding replicas: shared limiter store (Postgres/Redis) |
| R11 | Whole-document browser persistence cost grows with clinic size; localStorage outbox quota (~5 MB) | M / M | 400ms debounce, single outbox write per batch, pagehide journal | document >2-3 MiB or outbox >~500 rows: move outbox to IndexedDB, split document |
| R12 | Offline sync conflicts use field-level last-write-wins; concurrent edits may overwrite | M / M | Visit finalization lock; change-log ordering; conflict banner/rejected mutations | first reported lost edit: add field conflict UI/merge policy |
| R13 | Migration lock/regression; migrations are forward-only | M / M | explicit migrate step, pre-migration backup planned | large tables: `CREATE INDEX CONCURRENTLY` + expand/contract releases |
| R14 | Supply chain: 7-day cooldown (`minimumReleaseAge`) disabled | M / M | frozen lockfile in CI, audit, Semgrep, digest pins, trustPolicy | after 0.4.2 entries age out: enable `minimumReleaseAge: 10080` and remove nosemgrep |
| R15 | No production metrics/tracing/log aggregation beyond stdout logs | H / M | `/healthz`, `/readyz`, structured request ids, docker log rotation | Phase 1: uptime probe + backup heartbeat + DB size/latency dashboard |
| R16 | Browser data cleared (IndexedDB/localStorage) before sync configured | M / M | onboarding local-first language; backup export exists for clinic document | make backup reminder explicit; include pharmacy |
| R17 | Cloudflare/R2 outage blocks sync and media, Cloudflare Pages outage blocks app load | M / M | local-first clients keep working offline; installed PWA caches shell | acceptable degraded mode; document support path |
| R18 | PII exposure via logs/operator tooling | L / H | request logs exclude query/body/tokens; encrypted backups; scoped credentials | audit operator access; log retention policy |

## 5. Incremental rollout plan

Every step is independently deployable and reversible; no step requires a
production outage except the final restore/failover drill.

### Phase 0 - baseline hardening (0.5.4/0.5.5)

- Security fixes: hotel bind guard, rate-limit keying/eviction, alerts length,
  backup archive caps, CSP tightening, CI audit/pins.
- Pipeline: turbo globalDependencies, single affected graph
  typecheck/test/build/lint, node pin, Rust api-common coverage.
- Runtime/DB: batched push transaction + savepoints (N commits/locks -> 1 per
  batch), index migration 0004, pool timeouts, web cleanup (single tokens
  source, shared primitives, fixed pharmacy license status).
- Verification: local full suites + staging checklist; no production touched.

### Phase 1 - operations hardening (1-2 weeks, low risk, no schema changes)

- Enable R2 versioning and offsite backup copy; add backup failure/absence
  alert; schedule weekly staging restore drill.
- Turn on PostgreSQL `pg_stat_statements` (or managed equivalent) and record a
  baseline: DB size, table growth/day, p95 sync latency, push batch size,
  document size on staging; set alerts at the §2.5 thresholds.
- Write and rehearse one production restore drill during a maintenance window
  (with the pre-migration backup step added to the release checklist).
- **Exit criteria:** three consecutive successful automated restore checks,
  backup alert fired in a test, baseline metrics recorded.
- **Rollback:** each change is config/runbook only; disable cron/alerting.

### Phase 2 - reliability and cost (2-8 weeks, requires product/SLA decision)

- Backup: WAL-G/pgBackRest continuous WAL shipping to a separate encrypted
  bucket + 7-day PITR; monthly PITR restore drill.
- Retention/archival with device pull cursors for `change_log`; scheduled
  `processed_mutations` prune; audit export to encrypted R2.
- Clients: move outbox from localStorage to IndexedDB; add doc-size/outbox
  thresholds; include pharmacy (and hotel where applicable) in backup or
  decide sync scope.
- Search: if rare-term patient search exceeds the latency target, rewrite the
  list query into two indexed branches with `pg_trgm` GIN + `patients(client_id)`
  created concurrently (see §2.2).
- Enable `minimumReleaseAge: 10080` when lockfile entries are older than 7
  days; remove the two `nosemgrep` comments.
- Rate limiter shared store, presigned upload size/checksum binding,
  `hotel-api` auth or authenticated proxy.
- **Exit criteria:** PITR restore proven, retention job dry-run reviewed,
  outbox migration shipped with compatibility tests, load test at 10x pilot
  volume passes within latency budget.
- **Rollback:** keep old backup job active until PITR verification passes; new
  code paths behind flags/default-off where possible; retain old outbox key
  for one release read fallback.

### Phase 3 - scale out (trigger-based, not calendar-based)

Triggers: >100 clinics / >50k mutations/day / DB CPU >60% steady / p95 sync
>500 ms / single-VPS maintenance window unacceptable / SLA requires HA.

1. Add second API replica behind Cloudflare Tunnel/load balancer with shared
   rate-limit store; session-less bearer auth already supports replicas.
2. Replace direct pool connections with PgBouncer or managed pooling; move to
   managed PostgreSQL with PITR + HA standby if self-hosted ops is the risk.
3. Read replicas for reporting/exports only; keep sync pull on primary to
   preserve cursor consistency.
4. When one primary cannot hold write volume, shard by `clinic_id` into
   independent "cell" databases (no cross-clinic queries exist today); route
   by clinic id in API config or per-clinic connection string; each cell has
   its own backups/PITR.
5. Multi-region DR: cross-region backup copy + restore runbook; active-active
   is unnecessary for single-clinic workloads - prefer warm standby cells.
- **Exit criteria:** failover drill from replica/restore, sustained load test
  at target clinic count, RPO/RTO met, cost model reviewed.

### Release procedure (each increment)

1. Pre-flight: CI green; backup before migration (for schema changes); stage
   env config review.
2. Expand migration first (additive columns/indexes, backward compatible);
   deploy new image to staging; run `GO-LIVE.md`; soak at least one working
   day for schema changes.
3. Promote the same commit-tagged image to production; run migrate then
   `up -d`; smoke `/readyz` + one owner/patient/visit/sync cycle.
4. Monitor error rate, p95 latency, DB CPU/connections, backup job for 24 h.
5. Rollback: previous image tag for code; for schema/data faults restore the
   pre-migration backup/PITR and fix forward. Never edit an applied migration.
