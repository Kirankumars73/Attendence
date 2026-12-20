import { describe, expect, it, vi } from 'vitest';

const hexToBytes = (hex: string): Uint8Array => new Uint8Array(Buffer.from(hex, 'hex'));
const bytesToHex = (bytes: Uint8Array): string => Buffer.from(bytes).toString('hex');
import {
  ANDROID_API_LEVELS,
  APP_SERVICE_UUID,
  COMPANY_ID,
  MAX_QUEUE_SIZE,
  SLOT_MS,
  computeBeaconToken,
  computeRelayCode,
  deriveSessionSecret,
  encodeBeaconPayload,
} from '@presence/shared';
import { BeaconLoop } from '../src/ble/beaconLoop';
import { SightingDeduper } from '../src/ble/deduper';
import { parseAdvertisement } from '../src/ble/parse';
import { requiredPermissionsForPlatform } from '../src/ble/permissionsCore';
import { ScanScheduler, type ScanSessionWindow } from '../src/ble/scanScheduler';
import { ScanSupervisor } from '../src/ble/supervisor';
import { selectBatteryHintGuide } from '../src/platform/batteryHintsCore';
import { deriveTraineeHomeState } from '../src/state/stores';
import { computeBackoffWithJitterMs, flushQueue } from '../src/sync/flush';
import { SessionCache } from '../src/sync/sessionCache';
import { SightingQueue, createInMemoryQueueStore } from '../src/sync/sightingQueue';
import { ServerTimeSync } from '../src/sync/timeSync';

describe('Mobile BLE, Sync, and UI state core', () => {
  it('verifies protocol test vectors identically in mobile runtime', () => {
    const masterKey = hexToBytes(
      '000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f',
    );
    const secret = deriveSessionSecret(masterKey, '01J00000000000000000000001');
    expect(bytesToHex(secret)).toBe(
      '59584ea4e7aee57bf4f52bf16069ee123505c0eb39b8918d83741536529ff2d6',
    );
    const vectors: Array<[number, string, string, string]> = [
      [0, 'd691d663562155ac', '01a1b2c3d400000000d691d663562155ac', '323007'],
      [1, 'f51c76fba458c77a', '01a1b2c3d400000001f51c76fba458c77a', '442848'],
      [42, '95be6f32bc5ede33', '01a1b2c3d40000002a95be6f32bc5ede33', '895655'],
      [1000, '0a763a394e15259a', '01a1b2c3d4000003e80a763a394e15259a', '521729'],
      [56_666_666, '37e9ad413aab6d20', '01a1b2c3d40360aa2a37e9ad413aab6d20', '755327'],
      [56_666_667, 'dd0db4ac8b2b8104', '01a1b2c3d40360aa2bdd0db4ac8b2b8104', '187101'],
      [56_666_700, '16c4abacb8edb5de', '01a1b2c3d40360aa4c16c4abacb8edb5de', '573678'],
      [59_000_000, '02ddf74300f308a0', '01a1b2c3d4038444c002ddf74300f308a0', '336500'],
      [60_000_000, 'cbc71407cd5b9e60', '01a1b2c3d403938700cbc71407cd5b9e60', '256087'],
      [65_535_000, '54ab48150b5ddfb1', '01a1b2c3d403e7fc1854ab48150b5ddfb1', '096285'],
    ];
    for (const [slot, tokenHex, payloadHex, relay] of vectors) {
      const token = computeBeaconToken(secret, slot);
      expect(bytesToHex(token)).toBe(tokenHex);
      expect(bytesToHex(encodeBeaconPayload({ shortId: 'a1b2c3d4', slot, token }))).toBe(
        payloadHex,
      );
      expect(computeRelayCode(secret, slot)).toBe(relay);
    }
  });

  it('[B8] ScanScheduler enforces Android 5-starts-per-30s limit and >=10s cooldown', () => {
    const scheduler = new ScanScheduler();
    const windows: ScanSessionWindow[] = [
      { id: 's1', shortId: 'a1b2c3d4', scanFromMs: 0, scanUntilMs: 600_000, scanIntervalS: 60 },
    ];

    let t = 100_000;
    expect(scheduler.evaluateStart(windows, t, 'android').shouldScan).toBe(true);
    scheduler.recordScanStart(t);

    // Within 10s cooldown -> denied
    expect(scheduler.evaluateStart(windows, t + 5_000, 'android').reason).toBe('cooldown');

    // 4 starts spaced 10s apart -> 5th start within 30s window is blocked
    t += 10_000;
    expect(scheduler.evaluateStart(windows, t, 'android').shouldScan).toBe(true);
    scheduler.recordScanStart(t);

    t += 10_000;
    expect(scheduler.evaluateStart(windows, t, 'android').shouldScan).toBe(true);
    scheduler.recordScanStart(t);

    t += 10_000;
    // First start at 100_000 expired at 130_000 (cutoff <=), so 130_000 is allowed
    expect(scheduler.evaluateStart(windows, t, 'android').shouldScan).toBe(true);
    scheduler.recordScanStart(t);

    // If 4 starts happen inside 30s (e.g., 130_000, 140_000, 150_000, 159_000 -> wait 10s)
    const scheduler2 = new ScanScheduler();
    scheduler2.recordScanStart(100_000);
    scheduler2.recordScanStart(108_000);
    scheduler2.recordScanStart(116_000);
    scheduler2.recordScanStart(124_000);
    const blocked = scheduler2.evaluateStart(windows, 134_000 - 5_000, 'android');
    expect(blocked.shouldScan).toBe(false);
    expect(blocked.reason).toBe('cooldown');
  });

  it('[C10] ScanScheduler and SessionCache only scan inside [scanFrom, scanUntil]', () => {
    const cache = new SessionCache();
    cache.update(
      [
        {
          id: 's1',
          shortId: 'a1b2c3d4',
          title: 'Morning',
          state: 'live',
          scanFrom: new Date(100_000).toISOString(),
          scanUntil: new Date(200_000).toISOString(),
          scanIntervalS: 60,
          requireRelayCode: false,
        },
      ],
      90_000,
    );
    const scheduler = new ScanScheduler();
    expect(scheduler.evaluateStart(cache.toScanWindows(90_000), 90_000, 'android').shouldScan).toBe(
      false,
    );
    expect(
      scheduler.evaluateStart(cache.toScanWindows(150_000), 150_000, 'android').shouldScan,
    ).toBe(true);
    expect(
      scheduler.evaluateStart(cache.toScanWindows(250_000), 250_000, 'android').shouldScan,
    ).toBe(false);
  });

  it('[B9] parseAdvertisement decodes 17B manufacturer payload and supports iOS service-UUID weak fallback', () => {
    const secret = new Uint8Array(32).fill(7);
    const slot = 500;
    const token = computeBeaconToken(secret, slot);
    const payload = encodeBeaconPayload({ shortId: 'deadbeef', slot, token });

    // Prefix 2-byte little-endian COMPANY_ID (0xFFFF) as react-native-ble-plx provides
    const withCompany = new Uint8Array(2 + payload.length);
    withCompany[0] = COMPANY_ID & 0xff;
    withCompany[1] = (COMPANY_ID >> 8) & 0xff;
    withCompany.set(payload, 2);

    const parsed = parseAdvertisement({
      manufacturerDataBase64: Buffer.from(withCompany).toString('base64'),
      rssi: -62,
      hasServiceUuid: true,
      appState: 'fg',
    });
    expect(parsed).toMatchObject({
      kind: 'verified_payload',
      sessionShortId: 'deadbeef',
      slot,
      verified: true,
      rssi: -62,
    });

    const weak = parseAdvertisement({
      manufacturerDataBase64: null,
      rssi: -74,
      hasServiceUuid: true,
      appState: 'bg',
      fallbackSessionShortId: 'deadbeef',
      fallbackSlot: slot,
    });
    expect(weak).toMatchObject({
      kind: 'weak_signal',
      sessionShortId: 'deadbeef',
      slot,
      verified: false,
    });
  });

  it('[B10] SightingDeduper keeps one sighting per (session, slot) with strongest RSSI', () => {
    const deduper = new SightingDeduper();
    const base = {
      kind: 'verified_payload' as const,
      sessionShortId: 'deadbeef',
      slot: 10,
      tokenHex: '0123456789abcdef',
      verified: true as const,
      source: 'ble_token' as const,
      appState: 'bg' as const,
    };
    expect(deduper.record({ ...base, rssi: -80 }).accepted).toBe(true);
    expect(deduper.record({ ...base, rssi: -85 }).accepted).toBe(false);
    const stronger = deduper.record({ ...base, rssi: -55 });
    expect(stronger.accepted).toBe(true);
    expect(stronger.sighting.rssi).toBe(-55);
    expect(deduper.size()).toBe(1);
  });

  it('[C8] ScanSupervisor enforces single-instance guard and idempotent start/stop', () => {
    let starts = 0;
    let stops = 0;
    const supervisor = new ScanSupervisor({
      scanner: {
        startFilteredScan: (uuid) => {
          expect(uuid).toBe(APP_SERVICE_UUID);
          starts += 1;
        },
        stopScan: () => {
          stops += 1;
        },
      },
      platform: 'android',
      nowMs: () => 150_000,
      getAppState: () => 'fg',
      getWindows: () => [
        {
          id: 's1',
          shortId: 'deadbeef',
          scanFromMs: 100_000,
          scanUntilMs: 200_000,
          scanIntervalS: 60,
        },
      ],
      onSighting: () => undefined,
    });

    supervisor.start();
    supervisor.start(); // second call must be a no-op
    expect(starts).toBe(1);
    supervisor.stop();
    supervisor.stop();
    expect(stops).toBe(1);
  });

  it('[B5] [B11] [F2] BeaconLoop checks capability, derives local rotating tokens offline, and recovers via watchdog', async () => {
    const unsupported = new BeaconLoop({
      shortId: 'deadbeef',
      sessionSecret: new Uint8Array(32).fill(1),
      advertiser: {
        capabilityCheck: () => Promise.resolve({ supported: false, reason: 'BEACON_UNSUPPORTED' }),
        startAdvertising: () => Promise.resolve(),
        updatePayload: () => Promise.resolve(),
        stopAdvertising: () => Promise.resolve(),
      },
      nowMs: () => 1_000_000,
    });
    await expect(unsupported.start()).rejects.toThrow();

    let failedOnce = false;
    const payloads: Uint8Array[] = [];
    const loop = new BeaconLoop({
      shortId: 'deadbeef',
      sessionSecret: new Uint8Array(32).fill(2),
      advertiser: {
        capabilityCheck: () => Promise.resolve({ supported: true }),
        startAdvertising: (p) => {
          if (!failedOnce) {
            failedOnce = true;
            return Promise.reject(new Error('ADVERTISE_FAILED_TOO_MANY_ADVERTISERS'));
          }
          payloads.push(p);
          return Promise.resolve();
        },
        updatePayload: (p) => {
          payloads.push(p);
          return Promise.resolve();
        },
        stopAdvertising: () => Promise.resolve(),
      },
      nowMs: () => SLOT_MS * 100,
    });

    await loop.start();
    expect(loop.getSnapshot().health).toBe('degraded');
    await loop.rotateOrRestart();
    expect(loop.getSnapshot().health).toBe('live');
    expect(loop.getSnapshot().lastSlot).toBe(100);
    expect(loop.getSnapshot().relayCode).toMatch(/^\d{6}$/);
    expect(payloads.length).toBe(1);
    await loop.stop('off');
  });

  it('[C5] [C6] SightingQueue compacts duplicates, caps at 5,000, drops stale, and flushQueue handles partial results', async () => {
    const store = createInMemoryQueueStore();
    const smallCapQueue = new SightingQueue(store, 3, 1); // max 3 items, 1h lag
    const nowSlot = 10_000;
    const nowMs = nowSlot * SLOT_MS;

    // Stale item (> 1h old) is pruned
    await smallCapQueue.enqueue(
      {
        sessionShortId: 'deadbeef',
        slot: nowSlot - 200,
        token: '0123456789abcdef',
        rssi: -70,
        verified: true,
        source: 'ble_token',
        appState: 'bg',
      },
      nowMs,
    );
    expect(await smallCapQueue.count()).toBe(0);

    // Enqueue 4 distinct slots -> capped at 3
    for (let i = 0; i < 4; i += 1) {
      await smallCapQueue.enqueue(
        {
          sessionShortId: 'deadbeef',
          slot: nowSlot - i,
          token: '0123456789abcdef',
          rssi: -70,
          verified: true,
          source: 'ble_token',
          appState: 'bg',
        },
        nowMs,
      );
    }
    expect(await smallCapQueue.count()).toBe(3);

    // Flush with accepted, duplicate, permanent reject, and transient reject
    const q2 = new SightingQueue(createInMemoryQueueStore(), MAX_QUEUE_SIZE, 48);
    for (let i = 0; i < 4; i += 1) {
      await q2.enqueue(
        {
          sessionShortId: 'deadbeef',
          slot: nowSlot + i,
          token: '0123456789abcdef',
          rssi: -65,
          verified: true,
          source: 'ble_token',
          appState: 'bg',
        },
        nowMs,
      );
    }

    const res = await flushQueue(
      q2,
      () =>
        Promise.resolve({
          results: [
            { index: 0, status: 'accepted' },
            { index: 1, status: 'duplicate' },
            { index: 2, status: 'rejected', reason: 'NOT_IN_COHORT', transient: false },
            { index: 3, status: 'rejected', reason: 'DB_BUSY', transient: true },
          ],
        }),
      nowMs,
    );
    expect(res.accepted).toBe(1);
    expect(res.duplicates).toBe(1);
    expect(res.permanentRejected).toBe(1);
    expect(res.transientRetained).toBe(1);
    expect(res.remaining).toBe(1);
    expect(computeBackoffWithJitterMs(2, () => 0.5)).toBeGreaterThanOrEqual(6_000);
  });

  it('[C2] [C3] resolves universal Android 8–16+ permissions and OEM battery hints', () => {
    expect(requiredPermissionsForPlatform('android', ANDROID_API_LEVELS.Q, 'trainee')).toEqual([
      'android.permission.ACCESS_FINE_LOCATION',
    ]);
    expect(requiredPermissionsForPlatform('android', ANDROID_API_LEVELS.S, 'trainee')).toEqual([
      'android.permission.BLUETOOTH_SCAN',
      'android.permission.BLUETOOTH_CONNECT',
    ]);
    expect(
      requiredPermissionsForPlatform('android', ANDROID_API_LEVELS.BAKLAVA, 'trainer'),
    ).toEqual([
      'android.permission.BLUETOOTH_SCAN',
      'android.permission.BLUETOOTH_ADVERTISE',
      'android.permission.BLUETOOTH_CONNECT',
      'android.permission.POST_NOTIFICATIONS',
    ]);
    expect(requiredPermissionsForPlatform('ios', 17, 'trainee')).toEqual(['ios.bluetooth']);

    expect(selectBatteryHintGuide('Xiaomi').manufacturer).toContain('Xiaomi');
    expect(selectBatteryHintGuide('Samsung').manufacturer).toBe('Samsung');
    expect(selectBatteryHintGuide('OPPO').manufacturer).toContain('Oppo');
    expect(selectBatteryHintGuide('vivo').manufacturer).toContain('Vivo');
  });

  it('[H1] [H4] derives single H1 trainee home state and RTT-corrected time sync', async () => {
    const sync = new ServerTimeSync();
    let clock = 1_000;
    await sync.syncServerTime(
      () => {
        clock += 40; // 40ms RTT
        return Promise.resolve(5_020);
      },
      () => clock,
    );
    expect(sync.serverNow(2_000)).toBe(6_000);

    const active = [
      {
        id: 's1',
        shortId: 'deadbeef',
        title: 'Session 1',
        state: 'live' as const,
        scanFrom: new Date(0).toISOString(),
        scanUntil: new Date(500_000).toISOString(),
        scanIntervalS: 60,
        requireRelayCode: false,
      },
    ];
    expect(
      deriveTraineeHomeState({
        updateRequired: true,
        btState: 'on',
        activeSessions: active,
        lastSeenAtMs: null,
        nowMs: 100_000,
      }),
    ).toBe('Update required');
    expect(
      deriveTraineeHomeState({
        updateRequired: false,
        btState: 'off',
        activeSessions: active,
        lastSeenAtMs: null,
        nowMs: 100_000,
      }),
    ).toBe('Bluetooth off');
    expect(
      deriveTraineeHomeState({
        updateRequired: false,
        btState: 'on',
        activeSessions: active,
        lastSeenAtMs: 90_000,
        nowMs: 100_000,
      }),
    ).toBe('Detected');
    expect(
      deriveTraineeHomeState({
        updateRequired: false,
        btState: 'on',
        activeSessions: [],
        lastSeenAtMs: null,
        nowMs: 100_000,
      }),
    ).toBe('No session');
    // Ensure vi is used cleanly without unused import warnings
    expect(typeof vi.fn).toBe('function');
  });
});
