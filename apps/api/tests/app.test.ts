import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SignJWT } from 'jose';
import supertest from 'supertest';
import { loadEnv } from '../src/config/env.js';
import { createLogger } from '../src/lib/logger.js';
import { fixedClock } from '../src/lib/clock.js';
import { createMasterKeyRing } from '../src/lib/masterKey.js';
import { LiveEventBus } from '../src/modules/live/eventBus.js';
import { createApp } from '../src/app.js';
import type { PrismaClient } from '@prisma/client';
import { compareSemver } from '../src/middleware/minAppVersion.js';

function makeTestEnv() {
  const mk = crypto.randomBytes(32).toString('base64');
  return loadEnv({
    NODE_ENV: 'test',
    PORT: '4000',
    TRUST_PROXY: '0',
    DATABASE_URL: 'mysql://presence:test@127.0.0.1:3306/presence_test',
    JWT_SECRET: 'a'.repeat(40),
    MASTER_KEYS: JSON.stringify({ '1': mk }),
    ACTIVE_MASTER_KEY_VERSION: '1',
    DEVICE_TOKEN_PEPPER: 'b'.repeat(40),
    CODE_PEPPER: 'c'.repeat(40),
    CORS_ORIGINS: 'http://localhost:5173',
    MIN_APP_VERSION_ANDROID: '1.0.0',
    MIN_APP_VERSION_IOS: '1.0.0',
  });
}

describe('API boot checks, config, middleware & probes', () => {
  it('[E9] refuses to start with weak JWT_SECRET or missing active master key version', () => {
    expect(() =>
      loadEnv({
        DATABASE_URL: 'mysql://u:p@127.0.0.1:3306/db',
        JWT_SECRET: 'short',
        MASTER_KEYS: JSON.stringify({ '1': crypto.randomBytes(32).toString('base64') }),
        ACTIVE_MASTER_KEY_VERSION: '1',
        DEVICE_TOKEN_PEPPER: 'b'.repeat(40),
        CODE_PEPPER: 'c'.repeat(40),
      }),
    ).toThrow();

    expect(() =>
      loadEnv({
        DATABASE_URL: 'mysql://u:p@127.0.0.1:3306/db',
        JWT_SECRET: 'a'.repeat(40),
        MASTER_KEYS: JSON.stringify({ '1': crypto.randomBytes(32).toString('base64') }),
        ACTIVE_MASTER_KEY_VERSION: '2',
        DEVICE_TOKEN_PEPPER: 'b'.repeat(40),
        CODE_PEPPER: 'c'.repeat(40),
      }),
    ).toThrow();
  });

  it('[E6] serves /healthz and /v1/time from injectable clock', async () => {
    const env = makeTestEnv();
    const fixedMs = Date.UTC(2026, 11, 20, 10, 0, 0);
    const fakeDb = {} as PrismaClient;
    const app = createApp(
      {
        env,
        db: fakeDb,
        logger: createLogger('silent'),
        clock: fixedClock(fixedMs),
        keys: createMasterKeyRing(env),
        liveBus: new LiveEventBus(),
      },
      { disableRateLimits: true },
    );

    const h = await supertest(app).get('/healthz');
    expect(h.status).toBe(200);
    expect((h.body as { ok: boolean }).ok).toBe(true);

    const t = await supertest(app).get('/v1/time');
    expect(t.status).toBe(200);
    expect(t.body).toEqual({ serverTimeMs: fixedMs });
  });

  it('[C4] responds 426 UPGRADE_REQUIRED when mobile X-App-Version is below minimum', async () => {
    expect(compareSemver('0.9.5', '1.0.0')).toBe(-1);
    expect(compareSemver('1.0.0', '1.0.0')).toBe(0);
    expect(compareSemver('1.2.0', '1.0.0')).toBe(1);

    const env = makeTestEnv();
    const app = createApp(
      {
        env,
        db: {} as PrismaClient,
        logger: createLogger('silent'),
        clock: fixedClock(Date.UTC(2026, 11, 20, 10, 0, 0)),
        keys: createMasterKeyRing(env),
        liveBus: new LiveEventBus(),
      },
      { disableRateLimits: true },
    );

    const res = await supertest(app)
      .get('/v1/time')
      .set('X-Platform', 'android')
      .set('X-App-Version', '0.5.0');
    expect(res.status).toBe(426);
    expect((res.body as { code: string }).code).toBe('UPGRADE_REQUIRED');
  });

  it('[E10] returns 503 DB_UNAVAILABLE on /readyz when database is unreachable', async () => {
    const env = makeTestEnv();
    const failingDb = {
      $queryRaw: () => Promise.reject(new Error('ECONNREFUSED')),
    } as unknown as PrismaClient;

    const app = createApp(
      {
        env,
        db: failingDb,
        logger: createLogger('silent'),
        clock: fixedClock(Date.UTC(2026, 11, 20, 10, 0, 0)),
        keys: createMasterKeyRing(env),
        liveBus: new LiveEventBus(),
      },
      { disableRateLimits: true },
    );

    const res = await supertest(app).get('/readyz');
    expect(res.status).toBe(503);
    expect((res.body as { code: string }).code).toBe('DB_UNAVAILABLE');
  });

  it('[G8] enforces CORS allow-list and omits unknown origin headers', async () => {
    const env = makeTestEnv();
    const app = createApp(
      {
        env,
        db: {} as PrismaClient,
        logger: createLogger('silent'),
        clock: fixedClock(Date.UTC(2026, 11, 20, 10, 0, 0)),
        keys: createMasterKeyRing(env),
        liveBus: new LiveEventBus(),
      },
      { disableRateLimits: true },
    );

    const allowed = await supertest(app).get('/v1/time').set('Origin', 'http://localhost:5173');
    expect(allowed.headers['access-control-allow-origin']).toBe('http://localhost:5173');

    const denied = await supertest(app).get('/v1/time').set('Origin', 'https://evil.example.com');
    expect(denied.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('[G7] rejects unknown JSON keys with 400 VALIDATION_ERROR in RFC 7807 format', async () => {
    const env = makeTestEnv();
    const app = createApp(
      {
        env,
        db: {} as PrismaClient,
        logger: createLogger('silent'),
        clock: fixedClock(Date.UTC(2026, 11, 20, 10, 0, 0)),
        keys: createMasterKeyRing(env),
        liveBus: new LiveEventBus(),
      },
      { disableRateLimits: true },
    );

    const res = await supertest(app)
      .post('/v1/auth/login')
      .send({ email: 'a@b.com', password: 'secretpassword', extra: 'nope' });
    expect(res.status).toBe(400);
    expect(res.headers['content-type']).toContain('application/problem+json');
    expect((res.body as { code: string }).code).toBe('VALIDATION_ERROR');
  });

  it('[G5] redacts sensitive fields from pino logs', () => {
    const lines: string[] = [];
    const logger = createLogger('info', {
      write(chunk: string) {
        lines.push(chunk);
      },
    });
    logger.info(
      {
        req: { headers: { authorization: 'Bearer super-secret-jwt' } },
        payload: {
          password: 'PlainPassword123!',
          refreshToken: 'refresh-secret-token',
          deviceToken: 'device-secret-token',
          sessionSecret: 'derived-session-secret',
          code: 'ABCD1234',
          email: 'trainee@example.com',
          token: 'bearer-tok',
        },
      },
      'audit check',
    );

    const output = lines.join('\n');
    expect(output).toContain('[REDACTED]');
    expect(output).not.toContain('super-secret-jwt');
    expect(output).not.toContain('PlainPassword123!');
    expect(output).not.toContain('refresh-secret-token');
    expect(output).not.toContain('device-secret-token');
    expect(output).not.toContain('derived-session-secret');
    expect(output).not.toContain('ABCD1234');
    expect(output).not.toContain('trainee@example.com');
    expect(output).not.toContain('bearer-tok');
  });

  it('enforces role matrix, injected-clock JWT expiry, and OpenAPI spec integrity', async () => {
    const env = makeTestEnv();
    let nowMs = Date.UTC(2026, 11, 20, 9, 0, 0);
    const clock = {
      now: () => new Date(nowMs),
      nowMs: () => nowMs,
    };
    const db = {
      user: {
        findUnique: () =>
          Promise.resolve({
            id: '01J00000000000000000000099',
            role: 'trainer',
            email: 't@test.local',
            name: 'Trainer',
            status: 'active',
          }),
      },
    } as unknown as PrismaClient;

    const app = createApp(
      {
        env,
        db,
        logger: createLogger('silent'),
        clock,
        keys: createMasterKeyRing(env),
        liveBus: new LiveEventBus(),
      },
      { disableRateLimits: true },
    );

    const nowSec = Math.floor(clock.nowMs() / 1000);
    const jwt = await new SignJWT({ role: 'trainer' })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject('01J00000000000000000000099')
      .setIssuedAt(nowSec)
      .setExpirationTime(nowSec + 900)
      .sign(new TextEncoder().encode(env.JWT_SECRET));

    // Unauthenticated rejected with 401
    const unauth = await supertest(app).get('/v1/trainers');
    expect(unauth.status).toBe(401);

    // Trainer denied admin routes with 403
    for (const req of [
      supertest(app).get('/v1/trainers'),
      supertest(app).get('/v1/audit'),
      supertest(app).get('/v1/privacy/retention'),
    ]) {
      const res = await req.set('Authorization', `Bearer ${jwt}`);
      expect(res.status).toBe(403);
      expect((res.body as { code: string }).code).toBe('FORBIDDEN');
    }

    // Advancing injected clock past 15-minute access TTL expires JWT
    nowMs += 16 * 60_000;
    const expired = await supertest(app)
      .get('/v1/policies/default')
      .set('Authorization', `Bearer ${jwt}`);
    expect(expired.status).toBe(401);
    expect((expired.body as { code: string }).code).toBe('TOKEN_EXPIRED');

    // OpenAPI spec is present and covers critical endpoints + schemas
    const openApiRaw = fs.readFileSync(
      path.resolve(__dirname, '../../../docs/openapi.json'),
      'utf8',
    );
    const spec = JSON.parse(openApiRaw) as {
      openapi: string;
      paths: Record<string, unknown>;
      components: { schemas: Record<string, unknown> };
    };
    expect(spec.openapi).toBe('3.1.0');
    expect(spec.paths['/v1/device/sightings']).toBeDefined();
    expect(spec.paths['/v1/device/relay-code']).toBeDefined();
    expect(spec.paths['/v1/sessions/{id}/start']).toBeDefined();
    expect(spec.paths['/v1/sessions/{id}/live/stream']).toBeDefined();
    expect(spec.components.schemas.ProblemDetails).toBeDefined();
    expect(spec.components.schemas.IngestSightingBatchRequest).toBeDefined();
  });
});
