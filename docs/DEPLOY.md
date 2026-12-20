# Deployment & Runbook

## Required Environment Variables

See `.env.example` for the full list and descriptions. The API refuses to boot if `JWT_SECRET` (< 32 chars), `DEVICE_TOKEN_PEPPER` (< 32 chars), `CODE_PEPPER` (< 32 chars), `MASTER_KEYS`, or `ACTIVE_MASTER_KEY_VERSION` is missing/invalid.

## Database Setup & Least Privilege

1. Apply migrations with `prisma migrate deploy` using a migration user (`presence_migrator`).
2. Run the API with a **least-privilege application user** (`presence_app`) that has `SELECT, INSERT, UPDATE, DELETE` on application tables, and **ONLY `SELECT, INSERT`** on `audit_log` (no `UPDATE` or `DELETE` grant):

```sql
CREATE USER 'presence_app'@'%' IDENTIFIED BY '<strong-password>';
GRANT SELECT, INSERT, UPDATE, DELETE ON presence.* TO 'presence_app'@'%';
REVOKE UPDATE, DELETE ON presence.audit_log FROM 'presence_app'@'%';
-- Note: if MySQL requires explicit table grants instead of DB-level REVOKE:
-- Grant SELECT, INSERT, UPDATE, DELETE per non-audit table and SELECT, INSERT on presence.audit_log.
FLUSH PRIVILEGES;
```

## Daily Backups & Documented Restore Test

1. Daily encrypted logical backup (run via cron / managed snapshot):

```bash
mysqldump --single-transaction --routines --triggers --set-gtid-purged=OFF \
  -h 127.0.0.1 -u presence_migrator -p presence | gzip > "presence-$(date -u +%F).sql.gz"
```

2. Quarterly restore drill (verify into an isolated staging database before signing off):

```bash
mysql -h 127.0.0.1 -u root -p -e "CREATE DATABASE IF NOT EXISTS presence_restore_test CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"
gunzip -c presence-YYYY-MM-DD.sql.gz | mysql -h 127.0.0.1 -u root -p presence_restore_test
mysql -h 127.0.0.1 -u root -p presence_restore_test -e "SELECT COUNT(*) AS sessions FROM sessions; SELECT COUNT(*) AS records FROM attendance_records;"
```

## Transport & Reverse Proxy

- Terminate TLS 1.2/1.3 at the reverse proxy (nginx/Caddy/ALB) and set `TRUST_PROXY=1` (matching hop count).
- `helmet` enables `Strict-Transport-Security` when `NODE_ENV=production`.
- Serve `apps/web/dist` with the strict CSP meta/header (`default-src 'self'`, API origin in `connect-src`, no inline scripts/styles).

## Rolling Key Rotation (`MASTER_KEYS`)

1. Generate a new 32-byte base64 key and add it to `MASTER_KEYS` as version `N+1` while keeping previous versions.
2. Set `ACTIVE_MASTER_KEY_VERSION=N+1` and restart API instances.
3. Existing sessions keep verifying with their stored `secret_key_version`; new sessions use `N+1`.

## Health & Monitoring

- Liveness: `GET /healthz`
- Readiness: `GET /readyz` (verifies MySQL connectivity and warns if app/DB clock skew > 2 s)
- Graceful shutdown: sends `SIGTERM`, stops cron jobs, drains active requests, closes Prisma connection.
