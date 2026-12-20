Presence: Master Build Prompt (BLE Proximity Attendance)

Working name ‘Presence’ (rename freely). Everything below the rule is the prompt. Paste it into Claude Code or Cursor at the repo root, or save it as docs/MASTER_PROMPT.md and tell the AI to read it first.

1. Role and operating rules

You are a senior full-stack and mobile engineer building Presence from scratch. Follow these rules for the whole project:

Read this entire document before writing any code. Then reply with: (a) the system restated in your own words, (b) answers you need to the open decisions in section 17, (c) your phase plan. Do not start coding until I confirm.

Do not invent library APIs. Check the current official docs for every library you use, pin exact versions, and record them in docs/DEPENDENCIES.md.

TypeScript strict mode everywhere. No any. No @ts-ignore without a comment explaining why.

Work in the phases of section 16. Finish a phase, run its tests, report the results, then wait for approval.

Phase 0 is a real-device spike. If real-device behaviour contradicts this document, stop and report it with evidence and a proposed alternative. Never silently downgrade a requirement.

Every edge case ID in section 9 must map to code and to at least one automated test whose name starts with the ID, for example [B1] rejects replayed token. Maintain the traceability table in docs/EDGE_CASES.md. Edge cases that are accepted limitations must be written up honestly there.

Never collect or store hardware addresses (MAC), advertising IDs, contacts, or location. Never ship mocked security: no hard-coded secrets, no disabled auth ‘for now’.

Keep modules small and pure where possible. All time-dependent logic takes an injected clock so it can be tested.

Write the README, .env.example, seed script and docker-compose so a new developer can run everything in under 15 minutes.

2. Product definition

Problem. Trainers need reliable attendance and proof of continuity (who was in the room, and for how long) without manual roll calls and without any extra hardware.

Solution. The trainer’s phone acts as a Bluetooth Low Energy (BLE) beacon that broadcasts a signed, rotating token. Each trainee’s app detects the beacon and reports sightings to the server. The server turns sightings into presence intervals and one attendance record per trainee per session.

Key design decision. Identity never comes from a Bluetooth or Wi-Fi address, because phones randomise them. Identity comes from an enrollment code bound to a roster entry, plus a device credential issued by the server. Detection runs on the trainee’s phone, which reports to the server. The server never tries to scan for phones.

Roles. Admin (trainers, policies, audit). Trainer (cohorts, sessions, beacon, reports). Trainee (enrolls, runs the app during sessions, views own history).

Hard constraints. No extra hardware (no routers, Raspberry Pis, dedicated beacons). Phones only. One mobile codebase for Android and iOS. Free and open-source libraries only.

Non-goals for v1. Proving the person (not just the phone) is present. Indoor positioning or multi-room triangulation. An iPhone as beacon host (v2, see B12). Payments. Chat.

Glossary. Beacon: the trainer device advertising the token. Slot: a 30-second window, slot = floor(unixMs / 30000). Sighting: a trainee device observed a beacon payload for one slot. Interval: a merged run of sightings. Break: scheduled time excluded from attendance maths. Outage: time the beacon was not working, excluded so trainees are not penalised.

3. Tech stack (fixed choices: ask before substituting)

Monorepo. pnpm workspaces, TypeScript 5 (strict), ESLint + Prettier, Vitest, Node 20 LTS.

Shared package (packages/shared). Pure TypeScript. Holds the token protocol, presence engine, zod schemas and error codes so the API, mobile app and web app can never disagree. Crypto must run in both Node and React Native, so use @noble/hashes (HMAC-SHA256 and a constant-time compare helper) instead of Node’s crypto.

Mobile (apps/mobile). React Native with Expo as a development build / prebuild (NOT Expo Go, because BLE needs native code), expo-router, TypeScript.

Scanning: react-native-ble-plx (iOS state restoration, Android scan filters).

Advertising (trainer beacon): evaluate react-native-ble-advertiser and alternatives in Phase 0. If none supports a rotating scan-response payload and runs reliably under a foreground service, write a small Expo config plugin plus a Kotlin native module around BluetoothLeAdvertiser.

Android foreground service: @notifee/react-native or equivalent, service type connectedDevice.

Storage: expo-secure-store (device token, trainer refresh token), expo-sqlite (sighting queue).

Other: expo-blur (glass), expo-notifications, expo-keep-awake, expo-network, expo-haptics, @tanstack/react-query, zustand.

API (apps/api). Node 20, Express, TypeScript, zod, Prisma ORM, MySQL 8, argon2 (argon2id), jose (JWT), pino + pino-http (with redaction), helmet, cors (allow-list), express-rate-limit, csv-parse, multer (CSV upload, memory storage, 2 MB cap), node-cron for jobs (guarded by MySQL GET_LOCK so each job runs once across instances), supertest + Vitest. The live roster uses Server-Sent Events (SSE).

Web (apps/web). React 18, Vite, TypeScript, React Router, TanStack Query. Plain CSS custom properties for the glass theme: no UI kit, no Tailwind. No charting library: the timeline and bars are small custom SVG/CSS components.

Database. MySQL 8, utf8mb4, every timestamp stored as UTC DATETIME(3). Docker Compose for local development.

Operations. /healthz (process up) and /readyz (database reachable). Structured JSON logs with request IDs. Graceful shutdown (drain SSE, finish in-flight batches). Configuration only through environment variables validated at boot with zod: the process must refuse to start on a missing or weak secret.

Not allowed. Wi-Fi scanning, MAC-address collection, location APIs, third-party analytics or ad SDKs, remote code loading.

4. Repository structure (create every file listed)

presence/├─ package.json                      workspaces; scripts: dev, build, test, lint, typecheck├─ pnpm-workspace.yaml├─ tsconfig.base.json                strict, noUncheckedIndexedAccess, exactOptionalPropertyTypes├─ eslint + prettier config, .editorconfig, .gitignore, .nvmrc├─ .env.example                      every variable documented (section 10)├─ docker-compose.yml                mysql:8 + adminer (dev only)├─ README.md                         setup, run, test, build, architecture diagram├─ docs/│  ├─ MASTER_PROMPT.md               this document│  ├─ PROTOCOL.md                    beacon payload + token spec (section 6) with test vectors│  ├─ EDGE_CASES.md                  traceability: edge case ID -> code -> test; accepted limitations│  ├─ SPIKE_REPORT.md                Phase 0 findings and decisions│  ├─ PRIVACY.md                     data inventory, retention, consent text, data-subject process│  ├─ TEST_MATRIX.md                 devices, OS versions, results│  ├─ DEPENDENCIES.md                pinned versions and why│  └─ DEPLOY.md                      env vars, migrations, backups, runbook├─ packages/shared/│  ├─ src/constants.ts               APP_SERVICE_UUID, SLOT_MS=30000, PAYLOAD_VERSION, COMPANY_ID, limits│  ├─ src/errors.ts                  error code enum + HTTP mapping│  ├─ src/time.ts                    slotFromMs(ms), slotStartMs(slot); never calls Date.now()│  ├─ src/crypto/secret.ts           deriveSessionSecret(masterKey, keyVersion, sessionId)│  ├─ src/crypto/token.ts            computeBeaconToken(secret, slot), verifyBeaconToken(secret, slot, token) constant-time│  ├─ src/crypto/payload.ts          encodeBeaconPayload(), decodeBeaconPayload() with version + length checks│  ├─ src/presence/intervals.ts      buildIntervals(slotTimes, policy)│  ├─ src/presence/windows.ts        activeWindows(session, breaks, pauses, outages), intersect(), subtract()│  ├─ src/presence/attendance.ts     computeAttendance(input) -> status, percent, flags│  ├─ src/presence/live.ts           isPresentNowNofM(sightings, now, policy) for the live roster│  ├─ src/presence/outages.ts        detectBeaconOutages(sightingsBySlot, heartbeats, policy)│  ├─ src/policy.ts                  Policy type, DEFAULT_POLICY, validatePolicy()│  ├─ src/names.ts                   normalizeName(), looksLikeDuplicate()│  ├─ src/csv.ts                     escapeCsvCell() (spreadsheet-formula-injection safe)│  ├─ src/schemas/*.ts               zod: auth, roster, enrollment, session, sighting, heartbeat, report│  ├─ src/index.ts│  └─ tests/                         table-driven + fast-check property tests; protocol test vectors├─ apps/api/│  ├─ prisma/schema.prisma, migrations/, seed.ts   (seed: admin, demo trainer, demo cohort with 30 trainees)│  ├─ src/server.ts                  boot, signal handling, graceful shutdown│  ├─ src/app.ts                     express app factory (testable)│  ├─ src/config/env.ts              zod-validated environment│  ├─ src/lib/                       db.ts, logger.ts, clock.ts (injectable), ids.ts, hash.ts, masterKey.ts, locks.ts, problem.ts│  ├─ src/middleware/                requestId, authUser (JWT), requireRole, authDevice (opaque token), validate(zod),│  │                                 rateLimiters, errorHandler, minAppVersion, noStore│  ├─ src/modules/│  │  ├─ auth/        login, refresh (rotation + reuse detection), logout, changePassword, lockout│  │  ├─ users/       createTrainer (admin), disableUser, listTrainers│  │  ├─ cohorts/     CRUD, timezone, owner, policy assignment│  │  ├─ policies/    getEffectivePolicy(cohortId), upsertPolicy (version bump)│  │  ├─ trainees/    importRosterCsv (dry-run + commit), quickAddTrainee, updateTrainee, deactivateTrainee, eraseTrainee│  │  ├─ enrollment/  issueEnrollmentCode, reissueEnrollmentCode(revokeExisting), redeemEnrollmentCode, exportCodeSheet│  │  ├─ devices/     me, listDevices, revokeDevice, recordHeartbeat, recordDeviceEvent, autoRevokeStale│  │  ├─ sessions/    create, update, start, pause, resume, end, reopen (15 min), cancel, addBreak, removeBreak, beaconTakeover│  │  ├─ beacon/      beaconHeartbeat, getBeaconCredentials (shortId + secret, owner only), outage CRUD│  │  ├─ sightings/   ingestSightingBatch (idempotent, per-item results), activeSessionsForDevice│  │  ├─ presence/    computeProvisional, finalizeAttendance, recomputeAttendance, intervalsForTrainee│  │  ├─ reports/     sessionReport, cohortSummary, exportSessionCsv, exportCohortCsv│  │  ├─ live/        liveRoster(sessionId), sseStream(sessionId) with Last-Event-ID resume│  │  ├─ overrides/   manualOverride(sessionId, traineeId, status, reason), audited│  │  ├─ privacy/     exportTraineeData, eraseTrainee, retention settings│  │  ├─ audit/       writeAudit(), listAudit()│  │  ├─ time/        GET /v1/time│  │  └─ health/      /healthz, /readyz│  ├─ src/jobs/       scheduler.ts, closeStaleSessions, finalizeEndedSessions, detectOutagesJob,│  │                  retentionPurge, autoRevokeStaleDevices, expireEnrollmentCodes│  └─ tests/          unit + integration (real MySQL via docker), load/simulate-sightings.ts├─ apps/mobile/│  ├─ app.config.ts                  permissions, plist keys, background modes, foreground service, plugins│  ├─ eas.json│  ├─ app/                           expo-router screens (section 14)│  ├─ src/ble/│  │  ├─ permissions.ts              ensureBlePermissions() per platform + OS version, openSettingsDeepLink()│  │  ├─ bluetoothState.ts           subscribeBluetoothState(), requireBluetoothOn()│  │  ├─ scanner.ts                  startFilteredScan(serviceUuid), stopScan()│  │  ├─ scanScheduler.ts            ScanScheduler: respects Android 5-starts-per-30s limit, window/interval policy│  │  ├─ parse.ts                    parseAdvertisement() -> decoded payload or weak sighting│  │  ├─ deduper.ts                  SightingDeduper (one per session + slot, keep strongest RSSI)│  │  ├─ supervisor.ts               ScanSupervisor: single-instance loop, restart on error, active only inside session windows│  │  ├─ advertiser.ts               startAdvertising(payload), updatePayload(payload), stopAdvertising(), capability check│  │  └─ beaconLoop.ts               BeaconLoop: rotates payload on slot boundaries using synced time, watchdog, typed failures│  ├─ src/sync/│  │  ├─ sightingQueue.ts            persistent SQLite queue: cap, compaction, drop-if-too-old│  │  ├─ flush.ts                    flushQueue(): batches <= 200, backoff + jitter, per-item result handling│  │  ├─ heartbeat.ts                device heartbeat (bt state, permissions, battery saver, app state) + trainer beacon heartbeat│  │  ├─ timeSync.ts                 syncServerTime(), serverNow() (RTT-corrected offset), re-sync on resume│  │  └─ sessionCache.ts             active-sessions cache with expiry; schedules scan windows│  ├─ src/platform/                  foregroundService.ts, keepAwake.ts, batteryHints.ts (OEM guidance), notifications.ts│  ├─ src/storage/                   secure.ts, db.ts (sqlite migrations)│  ├─ src/api/                       client.ts (typed fetch, token refresh, retry policy, 426 handling), endpoints.ts│  ├─ src/state/                     auth store, session store, device-health store│  ├─ src/ui/theme/                  tokens.ts, blur.tsx│  ├─ src/ui/components/             Glass components (section 14)│  └─ tests/                         pure-logic tests: scheduler, deduper, queue, parse, timeSync, token vectors├─ apps/web/│  ├─ index.html, vite.config.ts│  ├─ src/styles/                    tokens.css, glass.css, print.css│  ├─ src/api/                       typed client (shared schemas), auth refresh, SSE hook│  ├─ src/components/glass/          GlassCard, GlassButton, GlassInput, GlassTable, GlassModal, StatusChip, Timeline,│  │                                 LiveDot, Toast, EmptyState, Skeleton│  ├─ src/pages/                     Login, Cohorts, Roster, Sessions, SessionLive, SessionReport, CohortSummary,│  │                                 Policy, Trainers, Audit, Privacy│  └─ src/routes.tsx, src/main.tsx└─ scripts/                          simulate-sightings.ts (load test), gen-test-vectors.ts, check-licenses.ts

5. Data model (MySQL 8 via Prisma)

Conventions: ids are ULIDs (CHAR(26)) except sightings.id (BIGINT auto-increment). All timestamps DATETIME(3) UTC. Every foreign key is indexed. Enums are real enums with zod parity.

users: id, email (unique, lowercased), password_hash (argon2id), name, role (admin|trainer), status (active|disabled), failed_logins, locked_until, created_at, last_login_at.

refresh_tokens: id, user_id, family_id, token_hash (unique), expires_at, revoked_at, replaced_by_id, created_at, ip, user_agent. Reuse of an already-rotated token revokes the whole family.

cohorts: id, name, owner_id (users), timezone (IANA, for example Asia/Kolkata), status (active|archived), created_at.

policies: id, cohort_id (NULL = global default), version, scan_interval_s (60), gap_tolerance_s (180), present_threshold_pct (80), absent_below_pct (25), late_grace_min (10), early_leave_grace_min (10), count_unverified (false), min_rssi (NULL), auto_detect_outages (true), outage_threshold_s (180), finalize_grace_min (30), max_upload_lag_hours (48), scan_window_padding_min (10). A policy is copied into sessions.policy_snapshot at session start so later edits never rewrite history.

trainees: id, cohort_id, external_id (employee or enrollment number, UNIQUE with cohort_id), full_name, full_name_normalized, email (nullable), status (active|inactive), source (import|quick_add), created_at, deactivated_at. Index (cohort_id, status).

enrollment_codes: id, trainee_id, code_hash (unique), expires_at, redeemed_at, redeemed_device_id, revoke_existing, created_by, created_at.

devices: id, trainee_id, token_hash (unique), platform (ios|android), os_version, app_version, model_label (coarse, optional), status (active|revoked), consent_version, consented_at, created_at, last_seen_at, last_heartbeat_at, last_heartbeat (JSON: btState, permissions, batterySaver, appState), revoked_at, revoked_reason. At most one active device per trainee: a generated column active_flag = IF(status='active',1,NULL) with a UNIQUE index on (trainee_id, active_flag).

device_events: id, device_id, session_id (nullable), type (bt_off|bt_on|permission_revoked|permission_granted|battery_saver_on|battery_saver_off|app_foreground|app_background|scan_started|scan_stopped), at, meta JSON.

sessions: id, cohort_id, trainer_id, title, scheduled_start, scheduled_end, started_at, ended_at, state (scheduled|live|paused|ended|finalized|cancelled), short_id (CHAR(8) hex, unique among live/paused sessions), secret_key_version, policy_snapshot (JSON), finalized_at, beacon_last_heartbeat_at, beacon_device_label, created_at.

session_breaks: id, session_id, starts_at, ends_at, label, created_by.

session_pauses: id, session_id, paused_at, resumed_at.

beacon_outages: id, session_id, starts_at, ends_at, source (heartbeat|auto|manual), note.

sightings: id, session_id, device_id, trainee_id (denormalised), slot (INT UNSIGNED), slot_time (derived), rssi (SMALLINT NULL), verified (bool), source (ble_token|ibeacon_region), app_state (fg|bg|unknown), client_batch_id (CHAR(36)), received_at. UNIQUE (session_id, device_id, slot, source). INDEX (session_id, trainee_id, slot). Inserts use ON DUPLICATE KEY no-op so retries are safe.

presence_intervals (derived, rebuildable): id, session_id, trainee_id, starts_at, ends_at, sighting_count, rssi_median.

attendance_records: id, session_id, trainee_id, status (present|partial|absent|excused), present_seconds, active_seconds, percent (DECIMAL(5,2)), first_seen_at, last_seen_at, flags (JSON array), computed_version, computed_at, override_status, override_reason, overridden_by, overridden_at. UNIQUE (session_id, trainee_id). Recompute never touches the override columns. Effective status is override_status ?? status.

audit_log: id, actor_type (user|device|system), actor_id, action, entity_type, entity_id, meta JSON, ip, created_at. Append-only: the application DB user has no UPDATE or DELETE grant on this table.

Retention defaults: raw sightings and device_events 30 days after finalization. Intervals, attendance and audit 12 months. Configurable by env and enforced by retentionPurge.

6. Beacon and token protocol (the heart of the system)

Namespace. One constant 128-bit service UUID for the whole app (APP_SERVICE_UUID, generated once, kept in shared constants). Scanners filter on it. This is mandatory for iOS background scanning and for Android scanning with the screen off.

Session credentials. shortId is 4 random bytes (8 hex chars), unique among live/paused sessions (retry on collision at start). sessionSecret = HMAC-SHA256(masterKey[keyVersion], 'presence/session/' + sessionId), 32 bytes. The secret is never stored: the server derives it on demand. The trainee app never receives it. The trainer’s device receives it over TLS only when the session owner starts the session or takes over the beacon.

Slots and tokens. slot = floor(unixMs / 30000). token = first 8 bytes of HMAC-SHA256(sessionSecret, 'tok' || uint32_be(slot)). Comparison is constant-time.

Advertisement layout. Non-connectable, legacy-size advertisement. Primary packet: the 128-bit service UUID. Scan response: manufacturer-specific data (company ID 0xFFFF, the reserved testing value; revisit in Phase 0) with a 17-byte body:

byte 0: payload version (1)

bytes 1-4: session shortId

bytes 5-8: slot, uint32 big-endian

bytes 9-16: token

If Phase 0 shows scan responses are not reliably readable on a target platform, move the body to service data and report the new byte budget. The advertised payload is refreshed on every slot boundary.

Trainee verification path. The app decodes the payload (decodeBeaconPayload), checks version and length, matches shortId against the sessions returned by GET /v1/device/active-sessions for its cohort, and queues a sighting {sessionShortId, slot, token, rssi, appState}. The app cannot verify the token itself because it lacks the secret.

Server verification (ingestSightingBatch). For each item, all of these must hold: device is active and has consented; session found by shortId and belongs to the device’s cohort; session state is live, paused, or ended-but-not-finalized (finalized sessions follow D6); slot is within [sessionStartSlot - 1, sessionEndSlot + 1]; slot is not inside a pause (plus or minus one slot); verifyBeaconToken(secret, slot, token) passes; received_at - slotTime <= max_upload_lag_hours; not a duplicate. The canonical sighting time is slotTime = slot * 30000. The phone’s clock is never trusted for anything.

Unverified sightings. If a platform state prevents reading the payload (for example iOS background discovery that exposes only the service UUID), the app may submit a weak sighting with verified: false and no token, or an ibeacon_region event. These are stored but only count when policy.count_unverified is true, and they set the unverifiedOnly flag when a trainee has no verified sightings. Whether they exist at all is decided by the Phase 0 spike.

Test vectors. Publish at least 10 fixed (secret, slot, token) vectors in docs/PROTOCOL.md. Run them in shared tests and in a mobile unit test so every runtime computes identical tokens.

Known residual risk (document honestly). A colluding person can relay the live beacon payload to a remote phone within seconds. Rotation and verification limit replay and late forgery but cannot stop a live relay. v2 option: an on-screen rotating code as a second factor.

7. API surface

All routes live under /v1, speak JSON, are validated with zod, and return errors as RFC 7807 problem+json with a stable code. Auth types: User = trainer/admin bearer JWT (15 min) plus rotating refresh token. Device = opaque device token sent as Authorization: Device <token>. Public = rate-limited, no auth. Mobile requests send X-App-Version and X-Platform; below the minimum version the API answers 426 UPGRADE_REQUIRED.

Public

GET /time -> { serverTimeMs }

GET /healthz, GET /readyz

POST /enroll/redeem { code, device: { platform, osVersion, appVersion, modelLabel? } } -> { deviceToken, trainee: { name, externalId }, cohort: { name } }. The code is single-use; rate-limited per IP and globally.

User auth. POST /auth/login, /auth/refresh, /auth/logout, /auth/change-password. Five failed logins lock the account for 15 minutes (per account and per IP).

Admin. POST/GET/PATCH /trainers, POST /trainers/:id/disable, GET /audit, GET/PUT /policies/default.

Trainer (own cohorts; admin sees all)

Cohorts: POST/GET/PATCH /cohorts, GET /cohorts/:id/summary, GET /cohorts/:id/export.csv, GET/PUT /cohorts/:id/policy

Roster: POST /cohorts/:id/trainees/import?dryRun=true|false (multipart CSV), GET /cohorts/:id/trainees, POST /cohorts/:id/trainees (quick add, returns a fresh enrollment code), PATCH /trainees/:id, POST /trainees/:id/deactivate, POST /trainees/:id/enrollment-code { revokeExisting }, GET /cohorts/:id/enrollment-codes/sheet (printable), DELETE /devices/:id (revoke)

Sessions: POST/GET /sessions, GET/PATCH /sessions/:id, POST /sessions/:id/start | pause | resume | end | reopen | cancel, POST/DELETE /sessions/:id/breaks, POST /sessions/:id/beacon/takeover

Beacon (owner only): POST /sessions/:id/beacon/heartbeat { advertising, lastSlot, errors[] } -> { ok, superseded }, POST/DELETE /sessions/:id/outages (manual)

Live: GET /sessions/:id/live (snapshot), GET /sessions/:id/live/stream (SSE, supports Last-Event-ID)

Reports: GET /sessions/:id/report, GET /sessions/:id/export.csv, POST /sessions/:id/recompute, POST /sessions/:id/attendance/:traineeId/override { status, reason } (reason mandatory)

Device (trainee phone)

GET /device/me -> trainee, cohort, consent state, minimum app version

POST /device/consent { version }

GET /device/active-sessions -> sessions for my cohort whose scan window is open or opens within 60 minutes: { id, shortId, title, scanFrom, scanUntil, scanIntervalS }

POST /device/sightings { clientBatchId, items: [{ sessionShortId, slot, token?, rssi?, verified, source, appState }] } (max 200 items) -> { results: [{ index, status: accepted|duplicate|rejected, reason? }] }

POST /device/heartbeat { btState, permissions, batterySaver, appState, events? }

GET /device/attendance -> my sessions with status, percent and timeline intervals

DELETE /device (leave the programme: revokes the device, keeps history unless erasure is requested)

Rules. Every list endpoint paginates. Every write that can be retried is idempotent. Every state-changing action writes to audit_log. Unknown JSON keys are rejected. Responses never include secrets, token hashes or other trainees’ data.

8. Presence engine (specification)

Lives in packages/shared/src/presence. Pure, deterministic functions: same inputs always give the same output, no hidden clock, no I/O.

Inputs. Session start/end (actual), breaks, pauses, outages, the policy snapshot, and the trainee’s sightings (slotTime, verified, rssi), plus device events for flags.

Algorithm (computeAttendance).

Active windows = [startedAt, endedAt] minus pauses, minus breaks, minus outages. activeSeconds = total length. If it is 0, return status excused with flag noActiveTime.

Choose sightings: verified only, or verified plus unverified when count_unverified is true. If min_rssi is set, drop weaker sightings and set weakSignal when more than half were dropped. Dedupe to one per slot.

Build intervals (buildIntervals): sort slot times; start a new interval whenever the gap to the previous sighting exceeds gap_tolerance_s. Each interval spans [first - cov/2, last + cov/2] where cov = scan_interval_s. Clip to the session window.

presentSeconds = length of (intervals intersect active windows).

percent = presentSeconds / activeSeconds * 100, two decimals.

Status: percent >= present_threshold_pct -> present; percent >= absent_below_pct -> partial; otherwise absent.

Flags: late (first presence later than start + late grace, measured from the first active moment), leftEarly (last presence earlier than end - early-leave grace), weakSignal, unverifiedOnly, delayedUpload (any sighting uploaded more than 1 hour after its slot), deviceIssue (bt_off or permission_revoked events overlapping 20% or more of active time), lateAdded, notEnrolled (no active device), silentDevice (heartbeat gaps).

Worked examples (must be unit tests). 60-minute session, scan interval 60 s, gap tolerance 180 s.

Sightings at every minute mark 0-19 and 25-59: intervals [0, 19.5] and [24.5, 59.5] minutes; presentSeconds = 54.5 min; percent 90.83; status present; no flags.

Same sightings with a scheduled break from minute 20 to 25: active time = 55 min; present = 19.5 + 34.5 = 54 min; percent 98.18.

A 2-minute hole in sightings does not split an interval; a 4-minute hole does.

Live view (isPresentNowNofM). A trainee is ‘detected’ when seen in at least N of the last M expected scan checkpoints (defaults N=2, M=5). Live states: detected, recently_seen, not_detected, bt_off (from heartbeat), no_device, silent_device, beacon_silent (session-level).

Outage detection (detectBeaconOutages). (a) Heartbeat-based: no beacon heartbeat for longer than outage_threshold_s, or advertising=false. (b) Auto: a window of at least outage_threshold_s with zero verified sightings from every device while at least one device was seen in the preceding 10 minutes. Auto detection runs at finalization, because uploads are store-and-forward. (c) Manual: trainer marks a window.

Finalization. finalizeEndedSessions runs finalize_grace_min after the end. Before that, results are marked provisional. Late verified sightings re-trigger recomputeAttendance.

Property tests (fast-check). Adding sightings never decreases presentSeconds. Adding breaks never increases activeSeconds. Percent stays within 0-100. Intervals are sorted and non-overlapping. Sighting order is irrelevant. Recompute with unchanged inputs is byte-identical.

9. Edge case register

Each ID needs code plus a test named with the ID. ‘Fn’ lists the functions that own the behaviour.

A. Identity and enrollment

A1 Impersonation (typing someone else’s name). No free-text names. A code is bound to one roster entry and the app asks ‘You are <name> (<externalId>), correct?’ before consent. Fn: issueEnrollmentCode, redeemEnrollmentCode.

A2 Code guessing. 8 characters of Crockford base32 (40 bits), single use, 72 h TTL, stored only as peppered SHA-256, rate-limited per IP plus a global ceiling. Fn: enrollRateLimiter.

A3 Code shared or redeemed by the wrong person. First redeem wins; the roster shows redeemed time and device label; fix with reissueEnrollmentCode(revokeExisting: true), which kills the old device. Both audited.

A4 Duplicate names, typos, variants. Identity is external_id. normalizeName (case, whitespace, diacritics) drives duplicate warnings. importRosterCsv dry-run returns a row-level report (created, duplicate, invalid, with line numbers); commit is atomic.

A5 New member joins mid-session. quickAddTrainee in the trainer app creates the trainee and a code in one step. The trainee is scored on the full active time with flag lateAdded; the trainer can override.

A6 New phone, reinstall, cleared data. Reissue a code with revokeExisting. History stays on the trainee. The old token dies immediately.

A7 Two phones for one trainee. One active device, enforced in the database. Redeeming on a second phone revokes the first, audited.

A8 One phone for two trainees. Redeem on a device that already holds a token returns DEVICE_ALREADY_BOUND unless the user chose ‘Leave programme’ first. Reinstall bypass is an accepted limitation covered by A3 and the audit log.

A9 Trainee leaves or is removed. deactivateTrainee revokes devices and excludes them from future sessions; history is kept.

A10 Roster changes between sessions. The session roster is computed at finalization: trainees active at session end plus anyone with sightings. Trainees deactivated before the session started are excluded.

B. Beacon and signal

B1 Replay of an old token. Slot-window check, pause check, UNIQUE (session, device, slot). Fn: ingestSightingBatch, verifyBeaconToken.

B2 Live relay to a remote phone. Cannot be fully prevented (section 6). Mitigations: verified sightings must carry RSSI; flag trainees whose RSSI is constant or implausible; document in EDGE_CASES.md.

B3 Neighbouring room or corridor counts as present. RSSI recorded; optional min_rssi; weakSignal flag; trainer sees signal quality. Accepted limitation, written up.

B4 Several trainers or cohorts in one building. shortId plus cohort check. The app reports only sessions returned by active-sessions; the server rejects NOT_IN_COHORT; shortId collisions are prevented at start.

B5 Advertising fails (unsupported hardware, too many advertisers, data too large, Bluetooth toggled). advertiser.capabilityCheck() before start returns BEACON_UNSUPPORTED; typed errors; BeaconLoop watchdog restarts with backoff; the trainer UI shows live, degraded or off.

B6 Trainer phone dies, app killed, Bluetooth off. Beacon heartbeat every 30 s. A gap longer than outage_threshold_s creates a beacon_outages row (source heartbeat) that is excluded from the denominator, plus a ‘Beacon silent’ banner on the web. Auto detection is the backup. Fn: beaconHeartbeat, detectBeaconOutages.

B7 Slot boundary and clock skew. The trainer uses serverNow(). The payload carries the slot, so verifiers use the claimed slot, not the receiver’s clock. Server tolerance is plus or minus one slot.

B8 Android scan limits. Roughly 5 scan starts per 30 s per app, filters required with the screen off, Doze. ScanScheduler keeps one filtered low-power scan with windows at least 10 s apart, inside a foreground service. Tested with a fake clock.

B9 iOS background scanning. Filter on the service UUID, enable state restoration, expect coalesced and delayed discoveries. Do a foreground catch-up scan on app open. Use the unverified path only if the Phase 0 spike requires it. Tell trainees the limits during onboarding.

B10 Many devices, radio noise. Advertising is non-connectable. SightingDeduper keeps one sighting per (session, slot).

B11 Trainer device cannot advertise (older Android). BEACON_UNSUPPORTED at start with a clear message; another device can take over (B13).

B12 Trainer has only an iPhone. v1: the iOS app refuses to start a beacon (BEACON_UNSUPPORTED_PLATFORM) but can control the session and watch live data while an Android phone hosts the beacon. v2: a design validated in the spike.

B13 Beacon moved to another device mid-session. POST /beacon/takeover returns the same shortId and secret to the owner. The old host’s next heartbeat answers superseded: true and it stops advertising. Audited.

C. Trainee phone state

C1 Bluetooth off. subscribeBluetoothState logs a bt_off event, shows a banner and a local notification (‘Turn on Bluetooth to be counted’). The live roster shows ‘Bluetooth off’ instead of ‘away’. The report carries deviceIssue. Never auto-excused.

C2 Permission denied or revoked. ensureBlePermissions runs a guided flow with a settings deep link. Android 12+ needs BLUETOOTH_SCAN; Android 11 and below needs fine location for scanning. Revocations are logged as events.

C3 App swiped away, battery saver, OEM task killers (Xiaomi, Oppo, Vivo, Realme, Samsung sleeping apps). Android: persistent foreground service with a visible notification; batteryHints.ts shows device-specific steps; heartbeat gaps surface as silent_device. iOS: swipe-kill stops background work, and onboarding says so.

C4 Old app version or protocol. X-App-Version and PAYLOAD_VERSION; the minAppVersion middleware answers 426; the app shows a blocking update screen.

C5 Offline phone. Sightings persist in SQLite; flushQueue runs on connectivity or app resume; delivery is at-least-once with an idempotent server.

C6 Queue growth. Cap 5,000 items; compact to one per (session, slot); drop items older than max_upload_lag_hours.

C7 Wrong phone clock. Never used for validation; timeSync is for UX only.

C8 Duplicate scan loops after restarts. ScanSupervisor single-instance guard; idempotent start and stop.

C9 Short absences (restroom). Absorbed by gap_tolerance_s. Longer absences count unless a break is scheduled.

C10 Scanning outside sessions. The supervisor scans only inside [scanFrom, scanUntil] windows from active-sessions, and the UI shows when scanning is active.

D. Presence logic

D1 One missed scan is not absence. Coverage plus gap tolerance; live N-of-M rule.

D2 Late arrival, early leave. Flags with grace periods; percent reflects actual absence only.

D3 Scheduled breaks. Removed from numerator and denominator.

D4 Pause and resume. Removed the same way; the beacon stops on pause and restarts on resume.

D5 Session ends early or overruns. The denominator uses actual started_at to ended_at; scheduled times are informational.

D6 Late uploads after the session. finalizeEndedSessions runs after the grace period. A verified sighting that arrives later, within max_upload_lag_hours, triggers recomputeAttendance (version + 1) and an audit entry. Overrides are preserved.

D7 Manual override. manualOverride requires a reason, is audited, and is never overwritten by recompute. The report shows computed and effective status side by side.

D8 Policy changed after the fact. Sessions use their snapshot. recomputeAttendance(sessionId, { policy }) creates a new version and keeps the old values in audit meta.

D9 Timezones and DST. Store UTC; format with the cohort’s IANA zone; tests across a DST change (for example Europe/Berlin) and Asia/Kolkata.

D10 Nothing to measure. activeSeconds = 0 -> status excused with noActiveTime.

D11 Overlapping sessions for one cohort. Allowed with a warning at creation; sightings attach to the session matching the shortId.

D12 Programme-level view. cohortSummary aggregates percent, sessions attended and late counts per trainee, with date filters.

E. Backend and network

E1 Retried or duplicate uploads. clientBatchId, UNIQUE keys, ON DUPLICATE no-op; the response marks duplicate.

E2 Partial batch failure. Per-item results. The client deletes accepted, duplicate and permanently rejected items, and retries transient ones.

E3 Thundering herd when Wi-Fi returns. Client jitter on flush and heartbeat; per-device rate limit of 60 requests per minute; batches of at most 200; multi-row inserts.

E4 Server restart or deploy. Client backoff with jitter; the server drains on SIGTERM; writes are idempotent.

E5 Table growth. Indexes from section 5, retentionPurge with batched deletes (1,000 rows per loop).

E6 Server time authority. GET /v1/time; /readyz warns when app and DB clocks differ by more than 2 s.

E7 SSE disconnects. Last-Event-ID resume, 20 s keep-alive comments, polling fallback in the web hook.

E8 Multiple API instances. No in-process state except caches behind an interface; jobs use GET_LOCK.

E9 Master key rotation. sessions.secret_key_version; old versions stay loadable through MASTER_KEYS; new sessions use the active version.

E10 Database outage. 503 DB_UNAVAILABLE; devices keep queueing; /readyz fails so traffic routes away.

F. Trainer operations

F1 Session ended by mistake. reopenSession within 15 minutes, audited; the gap is recorded as a pause.

F2 Trainer logged out or offline mid-session. BeaconLoop depends only on the secret held in memory and secure storage and on the synced clock offset, never on the API. Heartbeats queue.

F3 Trainer forgets to stop. closeStaleSessions ends sessions 3 hours after scheduled_end, sets a flag, and tells the owner at next login.

F4 Wrong session started. Start needs explicit confirmation showing cohort, title and trainee count.

F5 Trainer disabled or leaves. An admin can reassign a cohort’s owner_id; disabling a user revokes their refresh tokens.

G. Security and privacy

G1 Stolen device token. Hashed at rest, TLS only, revokeDevice, auto-revoked after 90 days inactive.

G2 Session secret exposure. Per-session, derived, never logged, never sent to trainee apps, returned only to the owner.

G3 Tracking concerns. Scan windows only (C10), plain-language consent screen, no location, no MAC storage, visible scanning indicator.

G4 Data-subject requests. exportTraineeData; eraseTrainee anonymises personal fields and keeps aggregate counts.

G5 Log leaks. Redact authorization headers, tokens, codes, secrets and emails.

G6 CSV formula injection. escapeCsvCell prefixes a single quote to cells starting with =, +, -, @, tab or CR.

G7 Injection and XSS. zod on every input, parameterised queries through Prisma, React escaping, strict CSP on the web app.

G8 CORS and CSRF. Bearer tokens in headers (no cookies) and a CORS allow-list.

H. UX

H1 ‘Did I get counted?’ The trainee home shows exactly one state: Detected, Searching, Bluetooth off, No session, Beacon not found, Update required, plus last-seen time. Tokens are never shown.

H2 Monochrome status clarity. Status always uses icon, label and shape, never colour alone (section 13).

H3 Glass legibility. Reduce-transparency fallback and contrast rules (section 13).

H4 Slow or failing network. Show a queued indicator such as ‘3 sightings waiting to sync’.

10. Security and configuration

Passwords. argon2id, minimum 12 characters, lockout as in section 7.

Tokens. JWT access token 15 minutes (secret at least 32 bytes). Refresh tokens are opaque, rotated on every use, stored hashed, with reuse detection. Device token: 32 random bytes, base64url, peppered SHA-256 at rest, constant-time compare.

Transport. HTTPS only, HSTS, trust proxy configured explicitly.

Headers. helmet defaults; web CSP: default-src ‘self’, connect-src limited to the API origin, no inline scripts or styles; Cache-Control: no-store on authenticated JSON.

Rate limits. Login 10 per 15 min per IP and per account. Enroll 10 per 15 min per IP. Device sightings 60 per min per device. Heartbeat 6 per min per device. Trainer endpoints 300 per min per user.

Validation. zod strict objects, 1 MB body limit (2 MB for CSV import), unknown keys rejected.

Database. Least-privilege DB user; audit table without UPDATE/DELETE grants; Prisma Migrate; daily backups with a documented restore test.

Supply chain. Lockfile committed, pnpm audit and check-licenses.ts in CI.

Boot checks. Refuse to start if JWT_SECRET is shorter than 32 bytes, MASTER_KEYS or either pepper is missing, or the active master key version is not in MASTER_KEYS.

Environment variables (.env.example documents each): NODE_ENV, PORT, TRUST_PROXY, DATABASE_URL, JWT_SECRET, ACCESS_TTL_MIN, REFRESH_TTL_DAYS, MASTER_KEYS (JSON map of version to base64 32-byte key), ACTIVE_MASTER_KEY_VERSION, DEVICE_TOKEN_PEPPER, CODE_PEPPER, CORS_ORIGINS, MIN_APP_VERSION_ANDROID, MIN_APP_VERSION_IOS, RETENTION_SIGHTINGS_DAYS (30), RETENTION_RECORDS_MONTHS (12), ENROLL_CODE_TTL_HOURS (72), LOG_LEVEL, SSE_KEEPALIVE_S (20).

11. Privacy and compliance

Purpose limitation. Data is used for attendance during sessions only.

Data inventory (docs/PRIVACY.md). Collected: trainee name, external id, optional email, device platform, OS version, app version and a coarse model label, sightings (session, slot, RSSI), heartbeat state, attendance results. Not collected: location, MAC addresses, contacts, advertising IDs, other apps’ data.

Consent. A versioned in-app screen before any scanning, in plain language: what is collected, when scanning happens, who sees it, how long it is kept, how to leave and how to request erasure. Re-consent when the text changes. The text stays readable in Settings.

Visibility. Trainers see only their own cohorts.

Rights. Export, correction and erasure through exportTraineeData, updateTrainee, eraseTrainee, with the response process written down.

Retention. As in section 5, enforced by retentionPurge, which logs counts only.

Regions. Design for India’s Digital Personal Data Protection Act 2023 and, if EU trainees are involved, GDPR (lawful basis, records of processing, a short impact assessment). PRIVACY.md should state that this is engineering guidance and needs legal review before production.

12. Mobile platform requirements

Android (declared in app.config.ts)

Permissions: BLUETOOTH_SCAN (trainee), BLUETOOTH_ADVERTISE (trainer), BLUETOOTH_CONNECT only if a chosen library demands it, BLUETOOTH and BLUETOOTH_ADMIN with maxSdkVersion 30, ACCESS_FINE_LOCATION with maxSdkVersion 30 (scanning on Android 11 and below), POST_NOTIFICATIONS (Android 13+), FOREGROUND_SERVICE and FOREGROUND_SERVICE_CONNECTED_DEVICE (Android 14+), WAKE_LOCK, INTERNET, ACCESS_NETWORK_STATE.

Use the neverForLocation flag on BLUETOOTH_SCAN only if Phase 0 proves our custom service UUID is still delivered (the system may filter some beacon formats under that flag).

Declare uses-feature android.hardware.bluetooth_le as required.

Foreground service type connectedDevice, with a persistent notification: ‘Attendance tracking active’ (trainee) or ‘Beacon live’ (trainer).

Do not request REQUEST_IGNORE_BATTERY_OPTIMIZATIONS in store builds. Deep-link to the battery settings page and show OEM-specific steps from batteryHints.ts.

minSdk 26 unless Phase 0 shows a reason to go lower.

iOS (Info.plist through app.config.ts)

NSBluetoothAlwaysUsageDescription with a plain-language reason.

UIBackgroundModes: bluetooth-central for trainees. Add bluetooth-peripheral only if an iOS beacon host is built in v2.

Enable CoreBluetooth state restoration (restoreStateIdentifier) so the system can relaunch the app for scan events.

Request notification permission after consent, not at first launch.

Location usage strings only if the Phase 0 spike adopts an iBeacon-region fallback. Otherwise they must not appear.

Minimum iOS version as required by the chosen Expo SDK.

Shared behaviour

Onboarding order: enter code, confirm identity, consent, Bluetooth permission, notification permission, battery hints (Android), done. Every step has a clear explanation and a recovery path.

A ‘Fix issues’ screen reachable from Home shows a live checklist: Bluetooth on, permission granted, notifications on, battery optimisation hints seen, network reachable, app version supported.

Server time: serverNow() offset re-synced on app resume and every 10 minutes.

Trainer host: keep the screen awake while live, run the foreground service, show ‘Keep the phone plugged in’ and warn below 20% battery.

13. UI/UX and theme: black and white glass

Intent. Strictly monochrome (pure black, white and greys) with glassmorphism: frosted translucent panels floating over a dark canvas that has soft luminous grey shapes behind them. No colour anywhere, including status indicators and charts.

Principles

Glass needs something to blur. Render the canvas as near-black with two or three large blurred white radial blobs at 6-12% opacity, drifting slowly (static when reduced motion is on). Flat pure black makes glass invisible.

Hierarchy comes from opacity and size, not colour. Primary text #FFF, secondary 66%, tertiary 42% (decorative or disabled text only, because it fails 4.5:1).

Status is shape plus icon plus label, never colour.

Calm motion: 200-300 ms ease-out, no bounce, respect reduced motion.

Contrast: body text at least 4.5:1 against the worst-case blurred background, large text at least 3:1. Test with the blobs at maximum brightness.

Dark is the default. A light variant inverts the tokens (white canvas, black-tinted glass) via data-theme='light'. Follow the system setting unless the user chooses.

Web tokens (tokens.css and glass.css)

:root {  color-scheme: dark;  --bg: #000000;  --bg-elev: #0b0b0b;  --text: #ffffff;  --text-2: rgba(255,255,255,0.66);  --text-3: rgba(255,255,255,0.42);  --glass: rgba(255,255,255,0.07);  --glass-strong: rgba(255,255,255,0.12);  --glass-border: rgba(255,255,255,0.16);  --glass-highlight: rgba(255,255,255,0.22);  --glass-solid: #141414;  --blur: 24px;  --radius-sm: 12px;  --radius-md: 16px;  --radius-lg: 24px;  --shadow: 0 10px 40px rgba(0,0,0,0.55);  --ease: cubic-bezier(0.2, 0.8, 0.2, 1);}:root[data-theme='light'] {  color-scheme: light;  --bg: #ffffff;  --bg-elev: #f5f5f5;  --text: #000000;  --text-2: rgba(0,0,0,0.66);  --text-3: rgba(0,0,0,0.42);  --glass: rgba(0,0,0,0.05);  --glass-strong: rgba(0,0,0,0.09);  --glass-border: rgba(0,0,0,0.14);  --glass-highlight: rgba(255,255,255,0.7);  --glass-solid: #efefef;  --shadow: 0 10px 40px rgba(0,0,0,0.12);}body { background: var(--bg); color: var(--text); }body::before { /* luminous grey shapes for the glass to blur */  content: '';  position: fixed;  inset: -20%;  z-index: -1;  pointer-events: none;  background:    radial-gradient(40% 40% at 20% 20%, rgba(255,255,255,0.12), transparent 70%),    radial-gradient(35% 35% at 80% 30%, rgba(255,255,255,0.08), transparent 70%),    radial-gradient(45% 45% at 50% 90%, rgba(255,255,255,0.10), transparent 70%);  animation: drift 40s var(--ease) infinite alternate;}:root[data-theme='light'] body::before { opacity: 0.35; filter: invert(1); }@keyframes drift { to { transform: translate3d(3%, -2%, 0) scale(1.05); } }.glass {  background: var(--glass);  -webkit-backdrop-filter: blur(var(--blur)) saturate(140%);  backdrop-filter: blur(var(--blur)) saturate(140%);  border: 1px solid var(--glass-border);  border-radius: var(--radius-lg);  box-shadow: var(--shadow), inset 0 1px 0 var(--glass-highlight);}@media (prefers-reduced-transparency: reduce) {  .glass { background: var(--glass-solid); backdrop-filter: none; -webkit-backdrop-filter: none; }}@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {  .glass { background: var(--glass-solid); }}@media (prefers-reduced-motion: reduce) { body::before { animation: none; } }@media (prefers-contrast: more) { .glass { border-color: rgba(255,255,255,0.5); } }

Mobile glass. Use BlurView from expo-blur (intensity 40-60, dark tint) plus an overlay of rgba(255,255,255,0.06), a 1 px border at rgba(255,255,255,0.16), and a 1 px top highlight. Keep blurred areas small (cards, sheets, tab bar) and never stack more than two blur layers. Verify Android rendering on mid-range devices in Phase 2. If blur is unreliable there, fall back to an opaque #141414 surface at 92% alpha with the same border, which looks the same without the blur. Provide an in-app ‘Reduce transparency’ switch that forces the opaque fallback. Mirror the web tokens in src/ui/theme/tokens.ts.

Typography and spacing. Inter on web (self-hosted), the system font on mobile. Tabular numerals for times and percentages. Scale 12, 14, 16, 20, 28, 40. Weights 400, 500, 600. Body line-height 1.4. Spacing on a 4-point scale (4, 8, 12, 16, 24, 32, 48). Radii 12, 16, 24. Touch targets at least 44 points. Focus ring: 2 px white outline with a 2 px black offset so it shows on both themes.

Status encoding (monochrome)

Present: solid white pill, black text, check icon.

Partial: white outline pill, half-filled circle icon.

Absent: dashed grey outline, dimmed text, x icon.

Excused: white outline pill, shield-check icon.

Flags (late, left early, weak signal, device issue): small outlined tags with clock, arrow-out, low-signal and phone-alert icons plus text.

Live states: Detected = solid white dot with a soft pulse. Recently seen = white dot at half opacity. Not detected = hollow ring. Bluetooth off = bluetooth-slash icon. Silent device = moon icon. Beacon silent (session level) = full-width outlined glass banner with a triangle icon.

Timeline bar: track in --glass-strong, presence as solid white segments, breaks as diagonal hatching, outages as dotted outlines, unverified presence at 50% opacity.

Destructive actions: outlined button with a trash icon and a confirmation dialog. No red.

Print. print.css renders enrollment code sheets on white with black text, no blur, one trainee per cell, large monospaced codes.

14. Screens and components

Mobile (expo-router)

(auth)/welcome: ‘I’m a trainee’ or ‘I’m a trainer’.

(auth)/enroll: code entry (8 boxes, paste support), identity confirmation, consent, permissions wizard.

(auth)/trainer-login.

(trainee)/home: one status card showing exactly one H1 state, next-session card, queue indicator, ‘Fix issues’ entry.

(trainee)/history: sessions with status chip and percent; detail view with the timeline.

(trainee)/settings: device info, permission diagnostics, privacy text, ‘Reduce transparency’, theme, leave programme, version.

(trainer)/sessions: today’s sessions with a Start button.

(trainer)/session/[id]: start, pause, resume, end, add break; beacon health card (live, degraded or off, last slot, battery); live roster with search and filters (detected, not detected, Bluetooth off); quick-add trainee sheet showing the new code; beacon takeover.

(trainer)/beacon: full-screen ‘Beacon live’ view that keeps the device awake.

Shared: update-required screen, offline banner, error boundary.

Web pages. Login. Cohorts. Roster (CSV import with dry-run preview, per-trainee code actions, printable code sheet). Sessions (create, schedule, breaks). SessionLive (SSE roster, beacon banner). SessionReport (per-trainee status, percent, flags, timeline, override dialog, CSV export). CohortSummary. Policy (editable thresholds with plain-language help). Trainers (admin). Audit (admin). Privacy (consent text and retention).

Components (web and mobile equivalents). GlassCard, GlassButton (primary: white fill with black text; secondary: glass), GlassInput, GlassSheet/Modal, GlassTable (virtualised for 500+ rows), StatusChip, FlagTag, Timeline, LiveDot, CodeInput, Banner, Switch, Toast, EmptyState, Skeleton.

Copy rules. Short, plain sentences. Errors say what happened and what to do next. Never expose tokens, secrets or internal codes in the UI.

15. Testing and QA

Unit (Vitest). Shared crypto vectors; presence engine (table-driven plus property tests); names and CSV helpers; mobile pure logic (scheduler with a fake clock, deduper, queue, parse, timeSync).

API integration (supertest + real MySQL in Docker). Every endpoint; an auth matrix (each role and device against each route, allowed and denied); idempotency; partial batches; finalization and recompute; retention; lockout; rate limits; SSE resume.

Contract. The API, mobile and web all import the same zod schemas. A type error fails the build.

Load. scripts/simulate-sightings.ts: 300 simulated devices, one sighting per minute plus heartbeats over a compressed 4-hour session. Target p95 ingest under 200 ms and zero duplicate rows. Also a burst test: 300 devices flushing a 4-hour backlog (200 items per batch) at once with no errors.

Traceability gate. CI fails if any ID in section 9 has no test whose name starts with that ID.

Real-device matrix (docs/TEST_MATRIX.md). Android 10, 12, 13 and 14 on at least a Pixel, a Samsung and two of Xiaomi, Oppo, Vivo or Realme. iPhones on iOS 16, 17 and the latest. Per device: foreground 60 min; screen locked 60 min; backgrounded 60 min; app swiped away; battery saver on; Bluetooth toggled mid-session; airplane mode for 10 min then reconnect; permission revoked mid-session; reboot; low battery; 20+ phones in range; trainer screen off for 2 hours; trainer app killed (outage path); beacon takeover; timezone change.

Accessibility. VoiceOver and TalkBack labels on every status chip, dynamic type, contrast checks, reduced motion and reduced transparency.

Security. Auth bypass attempts, token replay, CSV injection, secrets-in-logs scan, dependency audit.

16. Phased delivery (stop for approval after each phase)

Phase 0: real-device spike (throwaway code in /spike, not shipped). Measure and write down:

Can an Android phone advertise a rotating 17-byte payload every 30 s under a foreground service with the screen off for 2 hours? Which library or native module works?

Can Android and iOS scanners read the payload in foreground, background and with the screen locked? What is the iOS background discovery cadence, and does a changing payload trigger new discoveries?

Does the ScanScheduler stay inside Android’s scan throttling?

How do at least two aggressive-battery Android phones behave when the app is backgrounded?

What is the RSSI spread in a typical room?

Does neverForLocation hide our advertisements?

Is scan-response data or service data the more reliable place for the payload?

Deliverable: docs/SPIKE_REPORT.md with the data, the decisions (payload placement, default scan interval, whether an unverified or iBeacon fallback is needed, documented iOS limits) and an updated section 6 if needed. Acceptance: I review and approve the report.

Phase 1: shared package, API, database. Acceptance: all tests green; edge cases in groups A, B (server side), D, E, F and G covered by tests; OpenAPI or an HTTP collection generated from the zod schemas; seed works; load targets met.

Phase 2: trainee app. Acceptance: enrollment, consent, permission wizard, windowed scanning, queue and flush, heartbeat, Home states, history, Fix issues screen, theme complete; runs on the test-matrix devices.

Phase 3: trainer beacon. Acceptance: start, pause, resume, end, breaks; BeaconLoop with watchdog and heartbeat; takeover; quick-add; live roster; the beacon stays live for 2 hours with the screen off on the test Android devices.

Phase 4: web dashboard. Acceptance: all pages, live SSE, reports, injection-safe CSV export, print code sheet, overrides, policy editor, audit view.

Phase 5: hardening. Acceptance: full device matrix executed and recorded; EDGE_CASES.md complete including accepted limitations; PRIVACY.md and DEPLOY.md final; accessibility pass; dependency and licence checks clean; EAS release builds install on the test devices.

17. Definition of done and open decisions

Definition of done. All phases accepted. CI green (typecheck, lint, tests, traceability gate, audit). A new developer runs the whole stack from the README in 15 minutes. No TODOs in security-sensitive code. Every environment variable documented. Every endpoint covered by a test. All docs written.

Open decisions: ask me these before coding, do not assume.

Which phones will trainers use? (v1 beacon host must be Android.)

How many trainees per session, and how long are sessions? (Sets load targets and default policy.)

Is a 60-second scan interval acceptable for battery, or do we want finer?

Hosting target, budget for API and MySQL, and the domain for HTTPS.

Distribution for the first rollout: Play Store and TestFlight, or direct APK? (iOS needs an Apple developer account.)

Legal region for the consent text: India only, or EU as well?

Do we want the on-screen rotating code as a second factor in v1 to counter relay attacks (B2)?

Are walk-ins common enough to build quick-add before the web dashboard?

Final name and branding (placeholder: Presence).
