# Presence — BLE Proximity Attendance

Phone-only Bluetooth Low Energy (BLE) proximity attendance and continuity system. No extra hardware, no MAC addresses, no GPS/location tracking, no contacts, no ads.

## Architecture

```
┌──────────────────┐   BLE (17B rotating token)   ┌──────────────────┐
│  Trainer Phone   │ ───────────────────────────► │  Trainee Phone   │
│  (Android host)  │   + On-screen 6-digit code   │  (Android 8–16+  │
│  BeaconLoop      │                              │   / iOS 16+)     │
└────────┬─────────┘                              └────────┬─────────┘
         │ HTTPS (JWT + heartbeat)                         │ HTTPS (Device token,
         │                                                 │ batched sightings)
         ▼                                                 ▼
┌────────────────────────────────────────────────────────────────────┐
│  Presence API (Node / Express / TypeScript / Prisma / MySQL 8)     │
│  • Token & relay-code verification   • Deterministic presence eng. │
│  • Append-only audit log             • Live SSE stream + resume    │
└───────────────────────────────┬────────────────────────────────────┘
                                │ HTTPS (JWT + SSE)
                                ▼
                  ┌──────────────────────────┐
                  │  Web Dashboard (React 18 │
                  │  monochrome glass UI)    │
                  └──────────────────────────┘
```

## Key Decisions (Confirmed)

- **Universal Android support (Android 8–16+):** Onboarding detects the OS version/API level and configures permissions, foreground service rules, and OEM battery hints dynamically.
- **Scale:** Designed for 50–200+ trainees per session (load-tested at 300 devices / 200-item bursts).
- **Trainee-selectable scan interval:** Default `60s`, configurable by trainees within cohort policy bounds (`minScanIntervalS`–`maxScanIntervalS`, default `15s`–`180s`).
- **v1 Relay-attack defense (B2):** Rotating 6-digit on-screen verification code derived from the session secret (`'otp' || uint32_be(slot)`), verified server-side via `POST /v1/device/relay-code`.
- **Compliance target:** Publication-ready consent and privacy documentation covering **India DPDP Act 2023** and **EU GDPR** (engineering guidance; requires legal review before launch).

## Repository Layout

- `packages/shared` — pure TypeScript protocol, `@noble/hashes` crypto, presence engine, policy, CSV formula-injection escaping, zod schemas.
- `apps/api` — Express + Prisma + MySQL 8 REST/SSE API, cron jobs, seed script.
- `apps/mobile` — React Native (Expo dev build) trainee scanner & trainer BLE beacon host.
- `apps/web` — React 18 + Vite monochrome glass dashboard.
- `docs/` — protocol vectors, edge-case traceability, privacy, spike report, dependencies, deploy, test matrix.
- `scripts/` — test vector generator, 300-device load simulator, traceability & license gates.

## Quick Start (Local, < 15 min)

```bash
# 1. Start MySQL 8 (requires Docker)
docker compose up -d mysql

# 2. Configure environment
cp .env.example .env
# Generate secrets for JWT_SECRET, MASTER_KEYS, DEVICE_TOKEN_PEPPER, CODE_PEPPER, SEED_*_PASSWORD

# 3. Install & build
pnpm install
pnpm --filter @presence/shared build
pnpm --filter @presence/api prisma:generate
pnpm --filter @presence/api prisma:migrate
pnpm --filter @presence/api prisma:seed

# 4. Run API & checks
pnpm dev:api
pnpm typecheck
pnpm lint
pnpm test
```

## Documentation

- [PROTOCOL.md](docs/PROTOCOL.md) — BLE payload, HMAC tokens, relay code, test vectors
- [EDGE_CASES.md](docs/EDGE_CASES.md) — Section 9 traceability register (A–H)
- [PRIVACY.md](docs/PRIVACY.md) — Data inventory, retention, DPDP & GDPR consent text
- [DEPENDENCIES.md](docs/DEPENDENCIES.md) — Pinned versions and rationale
- [SPIKE_REPORT.md](docs/SPIKE_REPORT.md) — Phase 0 real-device BLE spike checklist & status
- [DEPLOY.md](docs/DEPLOY.md) — Production deployment, backups, and runbook
- [TEST_MATRIX.md](docs/TEST_MATRIX.md) — Device matrix for Android 10–16 & iOS 16+
- [openapi.json](docs/openapi.json) & [api.http](docs/api.http) — OpenAPI 3.1.0 spec & HTTP collection generated from shared Zod schemas (`pnpm gen:openapi`)
