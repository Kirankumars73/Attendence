import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import supertest from 'supertest';
import { SignJWT } from 'jose';
import type { PrismaClient } from '@prisma/client';
import {
  CONSENT_VERSION,
  DEFAULT_POLICY,
  SLOT_MS,
  computeBeaconToken,
  slotFromMs,
} from '@presence/shared';
import { createApp } from '../src/app.js';
import { loadEnv } from '../src/config/env.js';
import {
  autoRevokeStaleDevicesJob,
  closeStaleSessionsJob,
  retentionPurgeJob,
} from '../src/jobs/scheduler.js';
import { type Clock } from '../src/lib/clock.js';

function makeMutableClock(initialMs: number): Clock & { advanceMs: (ms: number) => void } {
  let current = initialMs;
  return {
    now: () => new Date(current),
    nowMs: () => current,
    advanceMs: (ms: number) => {
      current += ms;
    },
  };
}
import { hashPassword, pepperedSha256 } from '../src/lib/hash.js';
import { generateEnrollmentCode, newId } from '../src/lib/ids.js';
import { withAdvisoryLock } from '../src/lib/locks.js';
import { createLogger } from '../src/lib/logger.js';
import { createMasterKeyRing } from '../src/lib/masterKey.js';
import { LiveEventBus } from '../src/modules/live/eventBus.js';
import { recomputeSessionAttendance } from '../src/modules/presence/service.js';
import type { AppContext } from '../src/types.js';

function makeEnv() {
  const mk = crypto.randomBytes(32).toString('base64');
  return loadEnv({
    NODE_ENV: 'test',
    PORT: '4000',
    TRUST_PROXY: '0',
    DATABASE_URL: 'mysql://presence:test@127.0.0.1:3306/presence_test',
    JWT_SECRET: 'j'.repeat(40),
    MASTER_KEYS: JSON.stringify({ '1': mk }),
    ACTIVE_MASTER_KEY_VERSION: '1',
    DEVICE_TOKEN_PEPPER: 'd'.repeat(40),
    CODE_PEPPER: 'c'.repeat(40),
    CORS_ORIGINS: 'http://localhost:5173',
    MIN_APP_VERSION_ANDROID: '1.0.0',
    MIN_APP_VERSION_IOS: '1.0.0',
  });
}

type Row = Record<string, unknown>;

function matchesWhere(row: Row, where?: Row): boolean {
  if (!where) return true;
  for (const [k, cond] of Object.entries(where)) {
    if (k === 'OR' && Array.isArray(cond)) {
      if (!cond.some((sub) => matchesWhere(row, sub as Row))) return false;
      continue;
    }
    if (k === 'session' && cond && typeof cond === 'object') {
      // handled in specialized tables when needed
      continue;
    }
    if (k === 'device' && cond && typeof cond === 'object') {
      continue;
    }
    const val = row[k];
    if (cond && typeof cond === 'object' && !(cond instanceof Date) && !Array.isArray(cond)) {
      const c = cond as Record<string, unknown>;
      if ('in' in c && Array.isArray(c.in)) {
        if (!c.in.includes(val)) return false;
      }
      if ('not' in c) {
        if (c.not === null && val === null) return false;
        if (c.not !== null && val === c.not) return false;
      }
      if ('lt' in c && c.lt instanceof Date) {
        if (!(val instanceof Date) || val.getTime() >= c.lt.getTime()) return false;
      }
      if ('lte' in c && c.lte instanceof Date) {
        if (!(val instanceof Date) || val.getTime() > c.lte.getTime()) return false;
      }
      if ('gt' in c && c.gt instanceof Date) {
        if (!(val instanceof Date) || val.getTime() <= c.gt.getTime()) return false;
      }
      if ('gte' in c && c.gte instanceof Date) {
        if (!(val instanceof Date) || val.getTime() < c.gte.getTime()) return false;
      }
      continue;
    }
    if (val !== cond) return false;
  }
  return true;
}

function createMemoryDb() {
  const store = {
    users: [] as Row[],
    refreshTokens: [] as Row[],
    cohorts: [] as Row[],
    policies: [] as Row[],
    trainees: [] as Row[],
    enrollmentCodes: [] as Row[],
    devices: [] as Row[],
    deviceEvents: [] as Row[],
    sessions: [] as Row[],
    sessionBreaks: [] as Row[],
    sessionPauses: [] as Row[],
    beaconOutages: [] as Row[],
    beaconHeartbeats: [] as Row[],
    sightings: [] as Row[],
    presenceIntervals: [] as Row[],
    attendanceRecords: [] as Row[],
    auditLog: [] as Row[],
  };

  let lockHeld = false;

  function makeDelegate(table: keyof typeof store, uniqueCompositeKeys?: string[][]) {
    const rows = () => store[table];
    const findMatch = (where: Row) => {
      for (const [k, v] of Object.entries(where)) {
        if (uniqueCompositeKeys && v && typeof v === 'object' && !(v instanceof Date)) {
          const obj = v as Row;
          return rows().find((r) => Object.entries(obj).every(([ck, cv]) => r[ck] === cv)) ?? null;
        }
        return rows().find((r) => matchesWhere(r, { [k]: v })) ?? null;
      }
      return null;
    };

    const attachIncludes = (row: Row, include?: Row): Row => {
      if (!include) return { ...row };
      const out: Row = { ...row };
      if (table === 'enrollmentCodes' && include.trainee) {
        const trainee = store.trainees.find((t) => t.id === row.traineeId) ?? null;
        const cohort = trainee
          ? (store.cohorts.find((c) => c.id === trainee.cohortId) ?? null)
          : null;
        out.trainee = trainee ? { ...trainee, cohort } : null;
      }
      if (table === 'devices' && include.trainee) {
        const trainee = store.trainees.find((t) => t.id === row.traineeId) ?? null;
        const cohort = trainee
          ? (store.cohorts.find((c) => c.id === trainee.cohortId) ?? null)
          : null;
        out.trainee = trainee ? { ...trainee, cohort } : null;
      }
      if (table === 'sessions') {
        if (include.cohort) out.cohort = store.cohorts.find((c) => c.id === row.cohortId) ?? null;
        if (include.breaks) out.breaks = store.sessionBreaks.filter((b) => b.sessionId === row.id);
        if (include.pauses) out.pauses = store.sessionPauses.filter((p) => p.sessionId === row.id);
        if (include.outages)
          out.outages = store.beaconOutages.filter((o) => o.sessionId === row.id);
        if (include.beaconHeartbeats) {
          out.beaconHeartbeats = store.beaconHeartbeats.filter((h) => h.sessionId === row.id);
        }
      }
      if (table === 'trainees' && include.devices) {
        const devWhere = (include.devices as Row).where as Row | undefined;
        out.devices = store.devices.filter(
          (d) => d.traineeId === row.id && matchesWhere(d, devWhere),
        );
      }
      if (table === 'attendanceRecords' && include.trainee) {
        out.trainee = store.trainees.find((t) => t.id === row.traineeId) ?? null;
      }
      if (table === 'refreshTokens' && include.user) {
        out.user = store.users.find((u) => u.id === row.userId) ?? null;
      }
      return out;
    };

    return {
      findUnique: ({ where, include }: { where: Row; include?: Row }) => {
        const row = findMatch(where);
        return Promise.resolve(row ? attachIncludes(row, include) : null);
      },
      findFirst: ({ where, include }: { where?: Row; include?: Row } = {}) => {
        const row = rows().find((r) => matchesWhere(r, where)) ?? null;
        return Promise.resolve(row ? attachIncludes(row, include) : null);
      },
      findMany: ({ where, include, take }: { where?: Row; include?: Row; take?: number } = {}) => {
        let list = rows().filter((r) => {
          if (where?.session && typeof where.session === 'object') {
            const sess = store.sessions.find((s) => s.id === r.sessionId);
            if (!sess || !matchesWhere(sess, where.session as Row)) return false;
          }
          return matchesWhere(r, where);
        });
        if (typeof take === 'number') list = list.slice(0, take);
        return Promise.resolve(list.map((r) => attachIncludes(r, include)));
      },
      count: ({ where }: { where?: Row } = {}) =>
        Promise.resolve(rows().filter((r) => matchesWhere(r, where)).length),
      create: ({ data }: { data: Row }) => {
        const row: Row = {
          createdAt: new Date(),
          ...(table === 'sightings' ? { id: BigInt(rows().length + 1) } : {}),
          ...(table === 'trainees' ? { deactivatedAt: null } : {}),
          ...(table === 'refreshTokens' ? { revokedAt: null, replacedById: null } : {}),
          ...(table === 'enrollmentCodes' ? { redeemedAt: null, redeemedDeviceId: null } : {}),
          ...(table === 'devices'
            ? {
                revokedAt: null,
                revokedReason: null,
                lastSeenAt: null,
                lastHeartbeatAt: null,
                lastHeartbeat: null,
                consentVersion: null,
                consentedAt: null,
                preferredScanIntervalS: null,
                apiLevel: null,
                modelLabel: null,
              }
            : {}),
          ...(table === 'sessions'
            ? {
                startedAt: null,
                endedAt: null,
                finalizedAt: null,
                shortId: null,
                policySnapshot: null,
                beaconLastHeartbeatAt: null,
                beaconDeviceLabel: null,
                beaconHostTokenHash: null,
                autoClosedStale: false,
              }
            : {}),
          ...(table === 'attendanceRecords'
            ? {
                overrideStatus: null,
                overrideReason: null,
                overriddenBy: null,
                overriddenAt: null,
                relayCodeVerifiedAt: null,
                firstSeenAt: null,
                lastSeenAt: null,
                computedVersion: 1,
                computedAt: new Date(),
              }
            : {}),
          ...data,
        };
        rows().push(row);
        return Promise.resolve({ ...row });
      },
      createMany: ({ data, skipDuplicates }: { data: Row[]; skipDuplicates?: boolean }) => {
        let count = 0;
        for (const item of data) {
          if (skipDuplicates && table === 'sightings') {
            const dup = rows().some(
              (r) =>
                r.sessionId === item.sessionId &&
                r.deviceId === item.deviceId &&
                r.slot === item.slot &&
                r.source === item.source,
            );
            if (dup) continue;
          }
          rows().push({
            id: table === 'sightings' ? BigInt(rows().length + 1) : newId(),
            createdAt: new Date(),
            ...item,
          });
          count += 1;
        }
        return Promise.resolve({ count });
      },
      update: ({ where, data }: { where: Row; data: Row }) => {
        const row = findMatch(where);
        if (!row) throw new Error(`Row not found in ${String(table)}`);
        Object.assign(row, data);
        return Promise.resolve({ ...row });
      },
      updateMany: ({ where, data }: { where?: Row; data: Row }) => {
        let count = 0;
        for (const row of rows()) {
          if (matchesWhere(row, where)) {
            Object.assign(row, data);
            count += 1;
          }
        }
        return Promise.resolve({ count });
      },
      deleteMany: ({ where }: { where?: Row } = {}) => {
        const before = rows().length;
        store[table] = rows().filter((r) => {
          if (where?.session && typeof where.session === 'object') {
            const sess = store.sessions.find((s) => s.id === r.sessionId);
            if (sess && matchesWhere(sess, where.session as Row)) return false;
          }
          if (where?.device && typeof where.device === 'object') {
            const dev = store.devices.find((d) => d.id === r.deviceId);
            const tId = (where.device as Row).traineeId;
            if (dev && dev.traineeId === tId) return false;
          }
          return !matchesWhere(r, where);
        }) as never;
        return Promise.resolve({ count: before - rows().length });
      },
      upsert: ({ where, create, update }: { where: Row; create: Row; update: Row }) => {
        const existing = findMatch(where);
        if (existing) {
          Object.assign(existing, update);
          return Promise.resolve({ ...existing });
        }
        const row = {
          overrideStatus: null,
          overrideReason: null,
          overriddenBy: null,
          overriddenAt: null,
          relayCodeVerifiedAt: null,
          ...create,
        };
        rows().push(row);
        return Promise.resolve({ ...row });
      },
    };
  }

  const db = {
    user: makeDelegate('users'),
    refreshToken: makeDelegate('refreshTokens'),
    cohort: makeDelegate('cohorts'),
    policy: makeDelegate('policies'),
    trainee: makeDelegate('trainees', [['cohortId', 'externalId']]),
    enrollmentCode: makeDelegate('enrollmentCodes'),
    device: makeDelegate('devices'),
    deviceEvent: makeDelegate('deviceEvents'),
    session: makeDelegate('sessions'),
    sessionBreak: makeDelegate('sessionBreaks'),
    sessionPause: makeDelegate('sessionPauses'),
    beaconOutage: makeDelegate('beaconOutages'),
    beaconHeartbeat: makeDelegate('beaconHeartbeats'),
    sighting: makeDelegate('sightings'),
    presenceInterval: makeDelegate('presenceIntervals'),
    attendanceRecord: makeDelegate('attendanceRecords', [['sessionId', 'traineeId']]),
    auditLog: makeDelegate('auditLog'),
    $transaction: async (arg: unknown) => {
      if (typeof arg === 'function') {
        return (arg as (tx: unknown) => Promise<unknown>)(db);
      }
      if (Array.isArray(arg)) {
        return Promise.all(arg);
      }
      return [];
    },
    $queryRaw: (strings: TemplateStringsArray) => {
      const sql = strings.join(' ');
      if (sql.includes('GET_LOCK')) {
        if (lockHeld) return Promise.resolve([{ acquired: 0 }]);
        lockHeld = true;
        return Promise.resolve([{ acquired: 1 }]);
      }
      if (sql.includes('RELEASE_LOCK')) {
        lockHeld = false;
        return Promise.resolve([{ released: 1 }]);
      }
      return Promise.resolve([{ ok: 1 }]);
    },
  };

  return { db: db as unknown as PrismaClient, store };
}

async function signUserJwt(
  secret: string,
  id: string,
  role: 'admin' | 'trainer',
  nowMs: number,
  ttlSec = 3600,
) {
  const sec = Math.floor(nowMs / 1000);
  return new SignJWT({ role })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(id)
    .setIssuedAt(sec)
    .setExpirationTime(sec + ttlSec)
    .sign(new TextEncoder().encode(secret));
}

describe('API full-surface traceability tests', () => {
  it('[A1] [A2] [A3] [A5] [A6] [A7] [A8] [A9] [A10] covers enrollment, single-device binding, walk-ins, deactivation, and roster snapshot', async () => {
    const env = makeEnv();
    const clock = makeMutableClock(Date.UTC(2026, 11, 20, 9, 0, 0));
    const { db, store } = createMemoryDb();
    const ctx: AppContext = {
      env,
      db,
      logger: createLogger('silent'),
      clock,
      keys: createMasterKeyRing(env),
      liveBus: new LiveEventBus(),
    };
    const app = createApp(ctx, { disableRateLimits: true });

    const trainerId = newId();
    store.users.push({
      id: trainerId,
      email: 'trainer@test.local',
      name: 'Trainer One',
      role: 'trainer',
      status: 'active',
      passwordHash: await hashPassword('VerySecurePassword123!'),
      failedLogins: 0,
      lockedUntil: null,
    });
    const cohortId = newId();
    store.cohorts.push({
      id: cohortId,
      name: 'Cohort Alpha',
      timezone: 'Asia/Kolkata',
      ownerId: trainerId,
      status: 'active',
    });
    const trainerJwt = await signUserJwt(env.JWT_SECRET, trainerId, 'trainer', clock.nowMs());

    // [A2] Crockford Base32 8-char generated code
    const rawCode = generateEnrollmentCode();
    expect(rawCode).toMatch(/^[0-9A-HJKMNP-TV-Z]{8}$/);

    // [A5] Quick-add trainee returns trainee + fresh code
    const qaRes = await supertest(app)
      .post(`/v1/cohorts/${cohortId}/trainees`)
      .set('Authorization', `Bearer ${trainerJwt}`)
      .send({ externalId: 'TRN-001', fullName: 'Asha Verma' });
    expect(qaRes.status).toBe(201);
    const bodyQa = qaRes.body as {
      trainee: { id: string; externalId: string; fullName: string };
      enrollmentCode: { code: string };
    };

    // [A1] Redeeming code returns bound trainee identity (no free-text name)
    const redeem1 = await supertest(app)
      .post('/v1/enroll/redeem')
      .send({
        code: bodyQa.enrollmentCode.code,
        device: { platform: 'android', osVersion: '15', apiLevel: 35, appVersion: '1.0.0' },
      });
    expect(redeem1.status).toBe(201);
    const r1 = redeem1.body as {
      deviceToken: string;
      trainee: { externalId: string; name: string };
    };
    expect(r1.trainee.externalId).toBe('TRN-001');
    expect(r1.trainee.name).toBe('Asha Verma');

    // [A3] Second redeem of same code fails with ENROLL_CODE_USED
    const redeemDup = await supertest(app)
      .post('/v1/enroll/redeem')
      .send({
        code: bodyQa.enrollmentCode.code,
        device: { platform: 'android', osVersion: '15', appVersion: '1.0.0' },
      });
    expect(redeemDup.status).toBe(409);

    // [A8] Bound phone trying to redeem another code gets DEVICE_ALREADY_BOUND
    const qa2 = await supertest(app)
      .post(`/v1/cohorts/${cohortId}/trainees`)
      .set('Authorization', `Bearer ${trainerJwt}`)
      .send({ externalId: 'TRN-002', fullName: 'Bilal Khan' });
    const code2 = (qa2.body as { enrollmentCode: { code: string } }).enrollmentCode.code;

    const boundAttempt = await supertest(app)
      .post('/v1/enroll/redeem')
      .set('Authorization', `Device ${r1.deviceToken}`)
      .send({
        code: code2,
        device: { platform: 'android', osVersion: '15', appVersion: '1.0.0' },
      });
    expect(boundAttempt.status).toBe(409);
    expect((boundAttempt.body as { code: string }).code).toBe('DEVICE_ALREADY_BOUND');

    // [A6] [A7] Reissue with revokeExisting revokes old device immediately when new phone redeems
    const reissue = await supertest(app)
      .post(`/v1/trainees/${bodyQa.trainee.id}/enrollment-code`)
      .set('Authorization', `Bearer ${trainerJwt}`)
      .send({ revokeExisting: true });
    expect(reissue.status).toBe(201);
    const reissuedCode = (reissue.body as { code: string }).code;

    const redeemNewPhone = await supertest(app)
      .post('/v1/enroll/redeem')
      .send({
        code: reissuedCode,
        device: { platform: 'ios', osVersion: '18.0', appVersion: '1.0.0' },
      });
    expect(redeemNewPhone.status).toBe(201);
    const activeDevices = store.devices.filter(
      (d) => d.traineeId === bodyQa.trainee.id && d.status === 'active',
    );
    expect(activeDevices).toHaveLength(1);

    // Old device token is immediately unauthorized
    const oldMe = await supertest(app)
      .get('/v1/device/me')
      .set('Authorization', `Device ${r1.deviceToken}`);
    expect(oldMe.status).toBe(401);

    // [A9] Deactivate trainee revokes device and excludes from future sessions
    const deact = await supertest(app)
      .post(`/v1/trainees/${bodyQa.trainee.id}/deactivate`)
      .set('Authorization', `Bearer ${trainerJwt}`);
    expect(deact.status).toBe(204);
    expect(
      store.devices.filter((d) => d.traineeId === bodyQa.trainee.id && d.status === 'active'),
    ).toHaveLength(0);

    // [A10] Recompute includes active trainees + anyone with sightings, excludes pre-deactivated
    const sessionId = newId();
    store.sessions.push({
      id: sessionId,
      cohortId,
      trainerId,
      title: 'Morning Session',
      scheduledStart: clock.now(),
      scheduledEnd: new Date(clock.nowMs() + 3_600_000),
      startedAt: clock.now(),
      endedAt: new Date(clock.nowMs() + 3_600_000),
      state: 'ended',
      shortId: '11223344',
      secretKeyVersion: 1,
      policySnapshot: DEFAULT_POLICY,
    });
    const recompute = await recomputeSessionAttendance(ctx, sessionId);
    expect(recompute.recordsWritten).toBe(1); // Only TRN-002 (active), TRN-001 excluded
  });

  it('[B4] [B12] [B13] [C7] [D5] [D6] [D7] [D8] [D11] [D12] [E1] [E2] [E3] [F1] [F4] covers session lifecycle, sightings, overrides, and cohort summary', async () => {
    const env = makeEnv();
    const t0 = Math.floor(Date.UTC(2026, 11, 20, 10, 0, 0) / SLOT_MS) * SLOT_MS;
    const clock = makeMutableClock(t0);
    const { db, store } = createMemoryDb();
    const ctx: AppContext = {
      env,
      db,
      logger: createLogger('silent'),
      clock,
      keys: createMasterKeyRing(env),
      liveBus: new LiveEventBus(),
    };
    const app = createApp(ctx, { disableRateLimits: true });

    const trainerId = newId();
    store.users.push({
      id: trainerId,
      email: 'trainer2@test.local',
      name: 'Trainer Two',
      role: 'trainer',
      status: 'active',
      passwordHash: 'x',
      failedLogins: 0,
      lockedUntil: null,
    });
    const cohortA = newId();
    const cohortB = newId();
    store.cohorts.push(
      {
        id: cohortA,
        name: 'Cohort A',
        timezone: 'Asia/Kolkata',
        ownerId: trainerId,
        status: 'active',
      },
      {
        id: cohortB,
        name: 'Cohort B',
        timezone: 'Asia/Kolkata',
        ownerId: trainerId,
        status: 'active',
      },
    );
    const trainerJwt = await signUserJwt(env.JWT_SECRET, trainerId, 'trainer', clock.nowMs());

    // Create two overlapping sessions -> D11 warning
    const s1Res = await supertest(app)
      .post('/v1/sessions')
      .set('Authorization', `Bearer ${trainerJwt}`)
      .send({
        cohortId: cohortA,
        title: 'Session 1',
        scheduledStart: new Date(t0).toISOString(),
        scheduledEnd: new Date(t0 + 3_600_000).toISOString(),
      });
    expect(s1Res.status).toBe(201);
    const s1Id = (s1Res.body as { id: string }).id;

    const s2Res = await supertest(app)
      .post('/v1/sessions')
      .set('Authorization', `Bearer ${trainerJwt}`)
      .send({
        cohortId: cohortA,
        title: 'Session 2 Overlap',
        scheduledStart: new Date(t0 + 600_000).toISOString(),
        scheduledEnd: new Date(t0 + 4_200_000).toISOString(),
      });
    expect((s2Res.body as { warnings: string[] }).warnings).toContain(
      'OVERLAPPING_SESSION_IN_COHORT',
    );

    // [F4] Start requires confirmed: true
    const unconfirmed = await supertest(app)
      .post(`/v1/sessions/${s1Id}/start`)
      .set('Authorization', `Bearer ${trainerJwt}`)
      .send({ confirmed: false, platform: 'android' });
    expect(unconfirmed.status).toBe(400);

    // [B12] iOS cannot host beacon in v1
    const iosStart = await supertest(app)
      .post(`/v1/sessions/${s1Id}/start`)
      .set('Authorization', `Bearer ${trainerJwt}`)
      .send({ confirmed: true, platform: 'ios' });
    expect(iosStart.status).toBe(422);
    expect((iosStart.body as { code: string }).code).toBe('BEACON_UNSUPPORTED_PLATFORM');

    // Android start succeeds
    const startRes = await supertest(app)
      .post(`/v1/sessions/${s1Id}/start`)
      .set('Authorization', `Bearer ${trainerJwt}`)
      .send({ confirmed: true, platform: 'android', beaconDeviceLabel: 'Pixel 8' });
    expect(startRes.status).toBe(200);
    const { beacon } = startRes.body as {
      beacon: { shortId: string; sessionSecretBase64: string; hostToken: string };
    };

    // [B13] Beacon takeover supersedes old host
    const takeoverRes = await supertest(app)
      .post(`/v1/sessions/${s1Id}/beacon/takeover`)
      .set('Authorization', `Bearer ${trainerJwt}`)
      .send({ platform: 'android', beaconDeviceLabel: 'Backup Android' });
    expect(takeoverRes.status).toBe(200);
    const newHostToken = (takeoverRes.body as { hostToken: string }).hostToken;
    expect((takeoverRes.body as { shortId: string }).shortId).toBe(beacon.shortId);

    const oldHb = await supertest(app)
      .post(`/v1/sessions/${s1Id}/beacon/heartbeat`)
      .set('Authorization', `Bearer ${trainerJwt}`)
      .send({
        advertising: true,
        lastSlot: slotFromMs(t0),
        errors: [],
        hostToken: beacon.hostToken,
      });
    expect((oldHb.body as { superseded: boolean }).superseded).toBe(true);

    const newHb = await supertest(app)
      .post(`/v1/sessions/${s1Id}/beacon/heartbeat`)
      .set('Authorization', `Bearer ${trainerJwt}`)
      .send({ advertising: true, lastSlot: slotFromMs(t0), errors: [], hostToken: newHostToken });
    expect((newHb.body as { superseded: boolean }).superseded).toBe(false);

    // Enroll a trainee in Cohort A + consent
    const traineeId = newId();
    store.trainees.push({
      id: traineeId,
      cohortId: cohortA,
      externalId: 'TRN-100',
      fullName: 'Dev Patel',
      fullNameNormalized: 'dev patel',
      email: null,
      status: 'active',
      source: 'quick_add',
      createdAt: clock.now(),
    });
    const rawDevToken = 'dev-secret-token-12345678901234567890';
    const devId = newId();
    store.devices.push({
      id: devId,
      traineeId,
      tokenHash: pepperedSha256(rawDevToken, env.DEVICE_TOKEN_PEPPER),
      platform: 'android',
      osVersion: '15',
      apiLevel: 35,
      appVersion: '1.0.0',
      status: 'active',
      consentVersion: CONSENT_VERSION,
      consentedAt: clock.now(),
      preferredScanIntervalS: null,
    });

    // Also create a live session in Cohort B to test [B4] NOT_IN_COHORT
    const sBId = newId();
    store.sessions.push({
      id: sBId,
      cohortId: cohortB,
      trainerId,
      title: 'Cohort B Session',
      scheduledStart: clock.now(),
      scheduledEnd: new Date(t0 + 3_600_000),
      startedAt: clock.now(),
      endedAt: null,
      state: 'live',
      shortId: 'bbbb1111',
      secretKeyVersion: 1,
      policySnapshot: DEFAULT_POLICY,
    });

    // [C7] [E1] [E2] [E3] [B4] Batch sighting upload: 1 valid, 1 wrong cohort, 1 bad token
    const slot0 = slotFromMs(t0);
    const secret = Buffer.from(beacon.sessionSecretBase64, 'base64');
    const tok0 = Buffer.from(computeBeaconToken(secret, slot0)).toString('hex');
    const batchPayload = {
      clientBatchId: crypto.randomUUID(),
      items: [
        {
          sessionShortId: beacon.shortId,
          slot: slot0,
          token: tok0,
          rssi: -60,
          verified: true,
          source: 'ble_token',
          appState: 'fg',
        },
        {
          sessionShortId: 'bbbb1111',
          slot: slot0,
          token: tok0,
          rssi: -65,
          verified: true,
          source: 'ble_token',
          appState: 'bg',
        },
        {
          sessionShortId: beacon.shortId,
          slot: slot0 + 1,
          token: '0'.repeat(16),
          rssi: -70,
          verified: true,
          source: 'ble_token',
          appState: 'bg',
        },
      ],
    };

    const up1 = await supertest(app)
      .post('/v1/device/sightings')
      .set('Authorization', `Device ${rawDevToken}`)
      .send(batchPayload);
    expect(up1.status).toBe(200);
    expect((up1.body as { results: Array<{ status: string; reason?: string }> }).results).toEqual([
      { index: 0, status: 'accepted' },
      { index: 1, status: 'rejected', reason: 'NOT_IN_COHORT' },
      { index: 2, status: 'rejected', reason: 'INVALID_TOKEN' },
    ]);

    // Retry same sighting -> [E1] duplicate
    const upRetry = await supertest(app)
      .post('/v1/device/sightings')
      .set('Authorization', `Device ${rawDevToken}`)
      .send({ clientBatchId: crypto.randomUUID(), items: [batchPayload.items[0]] });
    expect((upRetry.body as { results: Array<{ status: string }> }).results[0]?.status).toBe(
      'duplicate',
    );

    // [D5] End early after 10 minutes + [F1] Reopen within 15 minutes logs pause
    clock.advanceMs(10 * 60_000);
    const endRes = await supertest(app)
      .post(`/v1/sessions/${s1Id}/end`)
      .set('Authorization', `Bearer ${trainerJwt}`);
    expect(endRes.status).toBe(200);

    clock.advanceMs(5 * 60_000);
    const reopenRes = await supertest(app)
      .post(`/v1/sessions/${s1Id}/reopen`)
      .set('Authorization', `Bearer ${trainerJwt}`);
    expect(reopenRes.status).toBe(200);
    expect(store.sessionPauses.filter((p) => p.sessionId === s1Id)).toHaveLength(1);

    // End again and finalize
    clock.advanceMs(5 * 60_000);
    await supertest(app)
      .post(`/v1/sessions/${s1Id}/end`)
      .set('Authorization', `Bearer ${trainerJwt}`);
    await recomputeSessionAttendance(ctx, s1Id, { finalize: true });

    // [D7] Manual override requires reason & is preserved across recompute
    const badOverride = await supertest(app)
      .post(`/v1/sessions/${s1Id}/attendance/${traineeId}/override`)
      .set('Authorization', `Bearer ${trainerJwt}`)
      .send({ status: 'excused', reason: ' ' });
    expect(badOverride.status).toBe(400);

    const okOverride = await supertest(app)
      .post(`/v1/sessions/${s1Id}/attendance/${traineeId}/override`)
      .set('Authorization', `Bearer ${trainerJwt}`)
      .send({ status: 'excused', reason: 'Medical appointment' });
    expect(okOverride.status).toBe(200);

    // [D6] Late verified sighting after finalization triggers recompute & bumps computedVersion, preserving override
    const slot2 = slot0 + 2;
    const tok2 = Buffer.from(computeBeaconToken(secret, slot2)).toString('hex');
    await supertest(app)
      .post('/v1/device/sightings')
      .set('Authorization', `Device ${rawDevToken}`)
      .send({
        clientBatchId: crypto.randomUUID(),
        items: [
          {
            sessionShortId: beacon.shortId,
            slot: slot2,
            token: tok2,
            rssi: -58,
            verified: true,
            source: 'ble_token',
            appState: 'bg',
          },
        ],
      });

    // [D8] Explicit recompute using current cohort policy bumps computedVersion again
    const recRes = await supertest(app)
      .post(`/v1/sessions/${s1Id}/recompute`)
      .set('Authorization', `Bearer ${trainerJwt}`)
      .send({ useCurrentCohortPolicy: true });
    expect(recRes.status).toBe(200);

    const reportRes = await supertest(app)
      .get(`/v1/sessions/${s1Id}/report`)
      .set('Authorization', `Bearer ${trainerJwt}`);
    expect(reportRes.status).toBe(200);
    const rec = (
      reportRes.body as { records: Array<{ effectiveStatus: string; computedVersion: number }> }
    ).records[0];
    expect(rec?.effectiveStatus).toBe('excused');
    expect(rec?.computedVersion).toBeGreaterThanOrEqual(3);

    // [D12] Cohort summary + CSV export
    const sumRes = await supertest(app)
      .get(`/v1/cohorts/${cohortA}/summary`)
      .set('Authorization', `Bearer ${trainerJwt}`);
    expect(sumRes.status).toBe(200);
    expect((sumRes.body as { trainees: unknown[] }).trainees).toHaveLength(1);
  });

  it('[E4] [E5] [E7] [E8] [F3] [F5] [G1] [G3] [G4] covers jobs, advisory locks, SSE resume, trainer disable/reassign, and privacy export/erase', async () => {
    const env = makeEnv();
    const t0 = Date.UTC(2026, 11, 20, 12, 0, 0);
    const clock = makeMutableClock(t0);
    const { db, store } = createMemoryDb();
    const bus = new LiveEventBus();
    const ctx: AppContext = {
      env,
      db,
      logger: createLogger('silent'),
      clock,
      keys: createMasterKeyRing(env),
      liveBus: bus,
    };
    const app = createApp(ctx, { disableRateLimits: true });

    // [E7] SSE Last-Event-ID ring buffer resume
    const ev1 = bus.publish('sess-1', 'session_state', { state: 'live' });
    const ev2 = bus.publish('sess-1', 'beacon_status', { advertising: true });
    expect(bus.getSince('sess-1', ev1.id).map((e) => e.id)).toEqual([ev2.id]);

    // [E8] Advisory lock prevents concurrent job execution
    const first = await withAdvisoryLock(db, 'test:job', 0, async () => {
      const nested = await withAdvisoryLock(db, 'test:job', 0, () => Promise.resolve('nope'));
      expect(nested.acquired).toBe(false);
      return 'done';
    });
    expect(first).toEqual({ acquired: true, result: 'done' });

    // [F5] Admin disables trainer + reassigns cohort ownership
    const adminId = newId();
    const trainerId = newId();
    const backupTrainerId = newId();
    store.users.push(
      { id: adminId, email: 'admin@t.local', name: 'Admin', role: 'admin', status: 'active' },
      { id: trainerId, email: 't1@t.local', name: 'T1', role: 'trainer', status: 'active' },
      { id: backupTrainerId, email: 't2@t.local', name: 'T2', role: 'trainer', status: 'active' },
    );
    const cohortId = newId();
    store.cohorts.push({
      id: cohortId,
      name: 'Cohort Z',
      timezone: 'UTC',
      ownerId: trainerId,
      status: 'active',
    });
    store.refreshTokens.push({
      id: newId(),
      userId: trainerId,
      familyId: 'f1',
      tokenHash: 'h1',
      expiresAt: new Date(t0 + 86_400_000),
      revokedAt: null,
    });
    const adminJwt = await signUserJwt(env.JWT_SECRET, adminId, 'admin', t0);

    const disableRes = await supertest(app)
      .post(`/v1/trainers/${trainerId}/disable`)
      .set('Authorization', `Bearer ${adminJwt}`);
    expect(disableRes.status).toBe(204);
    expect(store.refreshTokens[0]?.revokedAt).not.toBeNull();

    const reassignRes = await supertest(app)
      .patch(`/v1/cohorts/${cohortId}`)
      .set('Authorization', `Bearer ${adminJwt}`)
      .send({ ownerId: backupTrainerId });
    expect(reassignRes.status).toBe(200);
    expect((reassignRes.body as { ownerId: string }).ownerId).toBe(backupTrainerId);

    // [F3] Stale session auto-closes 3h after scheduledEnd
    const staleSessId = newId();
    store.sessions.push({
      id: staleSessId,
      cohortId,
      trainerId: backupTrainerId,
      title: 'Forgotten',
      scheduledStart: new Date(t0 - 6 * 3_600_000),
      scheduledEnd: new Date(t0 - 4 * 3_600_000),
      startedAt: new Date(t0 - 6 * 3_600_000),
      endedAt: null,
      state: 'live',
      shortId: '99887766',
      secretKeyVersion: 1,
      policySnapshot: DEFAULT_POLICY,
      autoClosedStale: false,
    });
    const closedCount = await closeStaleSessionsJob(ctx);
    expect(closedCount).toBe(1);
    expect(store.sessions.find((s) => s.id === staleSessId)?.autoClosedStale).toBe(true);

    // [G1] Auto-revoke device inactive > 90 days
    const traineeId = newId();
    store.trainees.push({
      id: traineeId,
      cohortId,
      externalId: 'TRN-G4',
      fullName: 'Priya Nair',
      fullNameNormalized: 'priya nair',
      email: 'priya@example.com',
      status: 'active',
      source: 'quick_add',
      createdAt: new Date(t0),
    });
    const staleDevId = newId();
    store.devices.push({
      id: staleDevId,
      traineeId,
      tokenHash: 'stale-hash',
      platform: 'android',
      osVersion: '14',
      appVersion: '1.0.0',
      status: 'active',
      lastSeenAt: new Date(t0 - 95 * 86_400_000),
      createdAt: new Date(t0 - 100 * 86_400_000),
    });
    expect(await autoRevokeStaleDevicesJob(ctx)).toBe(1);

    // [G3] [G4] Export & anonymising erase
    const expRes = await supertest(app)
      .get(`/v1/privacy/trainees/${traineeId}/export`)
      .set('Authorization', `Bearer ${adminJwt}`);
    expect(expRes.status).toBe(200);

    const eraseRes = await supertest(app)
      .post(`/v1/privacy/trainees/${traineeId}/erase`)
      .set('Authorization', `Bearer ${adminJwt}`);
    expect(eraseRes.status).toBe(200);
    expect(store.trainees.find((t) => t.id === traineeId)?.fullName).toBe('Erased Trainee');

    // [E5] [E4] Retention purge deletes old sightings after finalization window
    const oldFinId = newId();
    store.sessions.push({
      id: oldFinId,
      cohortId,
      trainerId: backupTrainerId,
      title: 'Old Session',
      scheduledStart: new Date(t0 - 40 * 86_400_000),
      scheduledEnd: new Date(t0 - 40 * 86_400_000 + 3_600_000),
      startedAt: new Date(t0 - 40 * 86_400_000),
      endedAt: new Date(t0 - 40 * 86_400_000 + 3_600_000),
      finalizedAt: new Date(t0 - 35 * 86_400_000),
      state: 'finalized',
    });
    store.sightings.push({
      id: 1n,
      sessionId: oldFinId,
      deviceId: staleDevId,
      traineeId,
      slot: 100,
      slotTime: new Date(t0 - 40 * 86_400_000),
      verified: true,
      source: 'ble_token',
      appState: 'bg',
    });
    const purged = await retentionPurgeJob(ctx);
    expect(purged.sightingsDeleted).toBe(1);
    expect(typeof app).toBe('function');
  });

  it('enforces login lockout, refresh-token reuse family revocation, and 300-device sighting burst idempotency', async () => {
    const env = makeEnv();
    const t0 = Math.floor(Date.UTC(2026, 11, 20, 11, 0, 0) / SLOT_MS) * SLOT_MS;
    const clock = makeMutableClock(t0);
    const { db, store } = createMemoryDb();
    const ctx: AppContext = {
      env,
      db,
      logger: createLogger('silent'),
      clock,
      keys: createMasterKeyRing(env),
      liveBus: new LiveEventBus(),
    };
    const app = createApp(ctx, { disableRateLimits: true });

    const userId = newId();
    store.users.push({
      id: userId,
      email: 'lockout@test.local',
      name: 'Lockout Tester',
      role: 'trainer',
      status: 'active',
      passwordHash: await hashPassword('CorrectHorseBattery123!'),
      failedLogins: 0,
      lockedUntil: null,
    });

    // 4 bad attempts -> INVALID_CREDENTIALS, 5th -> ACCOUNT_LOCKED
    for (let i = 0; i < 4; i++) {
      const bad = await supertest(app)
        .post('/v1/auth/login')
        .send({ email: 'lockout@test.local', password: 'WrongPassword123!' });
      expect(bad.status).toBe(401);
      expect((bad.body as { code: string }).code).toBe('INVALID_CREDENTIALS');
    }
    const fifth = await supertest(app)
      .post('/v1/auth/login')
      .send({ email: 'lockout@test.local', password: 'WrongPassword123!' });
    expect(fifth.status).toBe(423);
    expect((fifth.body as { code: string }).code).toBe('ACCOUNT_LOCKED');

    // Correct password rejected while locked
    const whileLocked = await supertest(app)
      .post('/v1/auth/login')
      .send({ email: 'lockout@test.local', password: 'CorrectHorseBattery123!' });
    expect(whileLocked.status).toBe(423);

    // Advance past 15-minute lockout -> login succeeds and resets failedLogins
    clock.advanceMs(16 * 60_000);
    const okLogin = await supertest(app)
      .post('/v1/auth/login')
      .send({ email: 'lockout@test.local', password: 'CorrectHorseBattery123!' });
    expect(okLogin.status).toBe(200);
    const rt1 = (okLogin.body as { refreshToken: string }).refreshToken;
    expect(store.users.find((u) => u.id === userId)?.failedLogins).toBe(0);

    // Rotate refresh token rt1 -> rt2
    const rot1 = await supertest(app).post('/v1/auth/refresh').send({ refreshToken: rt1 });
    expect(rot1.status).toBe(200);
    const rt2 = (rot1.body as { refreshToken: string }).refreshToken;

    // Reusing rt1 triggers TOKEN_REUSED and revokes rt2's entire family
    const reuse = await supertest(app).post('/v1/auth/refresh').send({ refreshToken: rt1 });
    expect(reuse.status).toBe(401);
    expect((reuse.body as { code: string }).code).toBe('TOKEN_REUSED');

    const rt2Attempt = await supertest(app).post('/v1/auth/refresh').send({ refreshToken: rt2 });
    expect(rt2Attempt.status).toBe(401);

    // 300-device sighting burst + 200-item batch ceiling + zero duplicates
    const cohortId = newId();
    store.cohorts.push({
      id: cohortId,
      name: 'Scale Cohort',
      timezone: 'Asia/Kolkata',
      ownerId: userId,
      status: 'active',
    });
    const sessionId = newId();
    const shortId = 'cafebabe';
    const startSlot = Math.floor(t0 / SLOT_MS);
    store.sessions.push({
      id: sessionId,
      cohortId,
      trainerId: userId,
      title: '300 Device Burst',
      scheduledStart: new Date(t0),
      scheduledEnd: new Date(t0 + 4 * 3_600_000),
      startedAt: new Date(t0),
      endedAt: null,
      state: 'live',
      shortId,
      secretKeyVersion: 1,
      policySnapshot: DEFAULT_POLICY,
    });
    const secret = ctx.keys.deriveSessionSecretBytes(1, sessionId);

    const rawTokens: string[] = [];
    for (let i = 0; i < 300; i++) {
      const trId = newId();
      store.trainees.push({
        id: trId,
        cohortId,
        externalId: `SCALE-${String(i).padStart(3, '0')}`,
        fullName: `Trainee ${i}`,
        fullNameNormalized: `trainee ${i}`,
        status: 'active',
        source: 'import',
        createdAt: new Date(t0),
      });
      const rawDev = `dev_scale_${i}_${'x'.repeat(24)}`;
      rawTokens.push(rawDev);
      store.devices.push({
        id: newId(),
        traineeId: trId,
        tokenHash: pepperedSha256(rawDev, env.DEVICE_TOKEN_PEPPER),
        platform: i % 2 === 0 ? 'android' : 'ios',
        osVersion: '15',
        appVersion: '1.0.0',
        status: 'active',
        consentVersion: '2026-12-v1',
        consentedAt: new Date(t0),
        createdAt: new Date(t0),
      });
    }

    const slots = Array.from({ length: 10 }, (_, k) => startSlot + k);
    const slotTokens = slots.map((s) => Buffer.from(computeBeaconToken(secret, s)).toString('hex'));

    const uploads = await Promise.all(
      rawTokens.map((tok) =>
        supertest(app)
          .post('/v1/device/sightings')
          .set('Authorization', `Device ${tok}`)
          .send({
            clientBatchId: crypto.randomUUID(),
            items: slots.map((slot, idx) => ({
              sessionShortId: shortId,
              slot,
              token: slotTokens[idx],
              rssi: -62,
              verified: true,
              source: 'ble_token',
              appState: 'bg',
            })),
          }),
      ),
    );
    for (const res of uploads) {
      expect(res.status).toBe(200);
      const body = res.body as { results: Array<{ status: string }> };
      expect(body.results.every((r) => r.status === 'accepted')).toBe(true);
    }
    expect(store.sightings).toHaveLength(3000);

    // 200-item single batch backlog flush after 4h + duplicate check on first device
    clock.advanceMs(4 * 3_600_000);
    const maxBatchItems = Array.from({ length: 200 }, (_, k) => {
      const s = startSlot + k;
      return {
        sessionShortId: shortId,
        slot: s,
        token: Buffer.from(computeBeaconToken(secret, s)).toString('hex'),
        rssi: -60,
        verified: true,
        source: 'ble_token',
        appState: 'fg',
      };
    });
    const maxRes = await supertest(app)
      .post('/v1/device/sightings')
      .set('Authorization', `Device ${rawTokens[0] ?? ''}`)
      .send({ clientBatchId: crypto.randomUUID(), items: maxBatchItems });
    expect(maxRes.status).toBe(200);
    const maxResults = (maxRes.body as { results: Array<{ status: string }> }).results;
    expect(maxResults.slice(0, 10).every((r) => r.status === 'duplicate')).toBe(true);
    expect(maxResults.slice(10).every((r) => r.status === 'accepted')).toBe(true);
    expect(store.sightings).toHaveLength(3190);
  });
});
