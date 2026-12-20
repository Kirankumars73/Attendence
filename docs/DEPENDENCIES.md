# Pinned Dependencies

All versions are pinned exact (no `^` or `~`) for reproducible builds.

## Root / Tooling

- `typescript`: `5.7.2` — strict typechecking (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`).
- `eslint`: `9.17.0`, `typescript-eslint`: `8.18.2`, `@eslint/js`: `9.17.0` — strict type-checked linting.
- `prettier`: `3.4.2` — formatting.
- `vitest`: `2.1.8` — unit & integration tests.
- `tsx`: `4.19.2` — TypeScript script runner.

## `@presence/shared`

- `@noble/hashes`: `1.6.1` — audited pure JS HMAC-SHA256 working identically in Node and React Native.
- `zod`: `3.24.1` — strict runtime validation shared across API, web, and mobile.
- `fast-check`: `3.23.1` (dev) — property-based tests for the presence engine.

## `@presence/api`

- `express`: `4.21.2` — HTTP framework.
- `@prisma/client` / `prisma`: `5.22.0` — MySQL 8 ORM & migrations.
- `argon2`: `0.41.1` — argon2id password hashing.
- `jose`: `5.9.6` — JWT signing and verification.
- `pino`: `9.6.0`, `pino-http`: `10.4.0` — structured JSON logging with redaction.
- `helmet`: `8.0.0` — HTTP security headers.
- `cors`: `2.8.5` — strict origin allow-list.
- `express-rate-limit`: `7.5.0` — per-IP, per-device, and per-user rate limiting.
- `csv-parse`: `5.6.0` — roster CSV parsing.
- `multer`: `1.4.5-lts.1` — memory-storage multipart upload (2 MB cap).
- `node-cron`: `3.0.3` — scheduled jobs guarded by MySQL `GET_LOCK`.
- `ulid`: `2.3.0` — sortable 26-char IDs.
- `supertest`: `7.0.0` (dev) — HTTP integration testing.

## `@presence/web`

- `react` / `react-dom`: `18.3.1` — UI runtime.
- `react-router-dom`: `6.28.0` — client-side routing.
- `@tanstack/react-query`: `5.62.7` — API query & cache management.
- `vite`: `6.0.5`, `@vitejs/plugin-react`: `4.3.4` (dev) — bundler & dev server.

## `@presence/mobile`

- `expo`: `52.0.18`, `expo-router`: `4.0.9`, `react-native`: `0.76.5` — managed dev-build mobile runtime & file-based routing.
- `react-native-ble-plx`: `3.2.1` — BLE central scanning with iOS state restoration & Android scan filters.
- `expo-secure-store`: `14.0.0`, `expo-sqlite`: `15.0.3` — credential storage & persistent sighting queue.
- `expo-blur`: `14.0.1`, `expo-notifications`: `0.29.11`, `expo-keep-awake`: `14.0.1`, `expo-network`: `7.0.4`, `expo-haptics`: `14.0.0`, `expo-device`: `7.0.1`, `expo-linking`: `7.0.3`, `expo-constants`: `17.0.3` — monochrome glass blur, alerts, keep-awake, network/device checks.
- `zustand`: `5.0.2`, `@tanstack/react-query`: `5.62.7` — client state & API caching.
