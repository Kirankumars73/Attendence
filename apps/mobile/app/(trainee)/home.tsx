import { useEffect, useRef, useState } from 'react';
import { AppState, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { RELAY_CODE_DIGITS } from '@presence/shared';
import { mobileApi } from '../../src/api/endpoints';
import { subscribeBluetoothState } from '../../src/ble/bluetoothState';
import { checkBlePermissions } from '../../src/ble/permissions';
import { createBlePlxScanner } from '../../src/ble/scanner';
import { ScanSupervisor } from '../../src/ble/supervisor';
import {
  startForegroundService,
  stopForegroundService,
} from '../../src/platform/foregroundService';
import { notifyBluetoothOff } from '../../src/platform/notifications';
import { createSqliteQueueStore } from '../../src/storage/db';
import { SessionCache } from '../../src/sync/sessionCache';
import { ServerTimeSync } from '../../src/sync/timeSync';
import { HeartbeatBuffer } from '../../src/sync/heartbeat';
import { SightingQueue } from '../../src/sync/sightingQueue';
import { flushQueue } from '../../src/sync/flush';
import {
  deriveTraineeHomeState,
  useDeviceHealthStore,
  useSessionStore,
} from '../../src/state/stores';
import {
  Banner,
  GlassButton,
  GlassCard,
  GlassInput,
  ScreenShell,
} from '../../src/ui/components/Glass';
import { getThemeTokens } from '../../src/ui/theme/tokens';

export default function TraineeHomeScreen() {
  const router = useRouter();
  const theme = useDeviceHealthStore((s) => s.theme);
  const tokens = getThemeTokens(theme);

  const btState = useDeviceHealthStore((s) => s.btState);
  const permissions = useDeviceHealthStore((s) => s.permissions);
  const updateRequired = useDeviceHealthStore((s) => s.updateRequired);
  const setBtState = useDeviceHealthStore((s) => s.setBtState);
  const setPermissions = useDeviceHealthStore((s) => s.setPermissions);

  const activeSessions = useSessionStore((s) => s.activeSessions);
  const lastSeenAtMs = useSessionStore((s) => s.lastSeenAtMs);
  const queuedCount = useSessionStore((s) => s.queuedCount);
  const setActiveSessions = useSessionStore((s) => s.setActiveSessions);
  const markSightingSeen = useSessionStore((s) => s.markSightingSeen);
  const setQueuedCount = useSessionStore((s) => s.setQueuedCount);

  const [relayCode, setRelayCode] = useState('');
  const [relayMsg, setRelayMsg] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const timeSyncRef = useRef(new ServerTimeSync());
  const sessionCacheRef = useRef(new SessionCache());
  const hbRef = useRef(new HeartbeatBuffer());
  const queueRef = useRef<SightingQueue | null>(null);
  const supervisorRef = useRef<ScanSupervisor | null>(null);
  const prevBtRef = useRef(btState);

  const sessionsQuery = useQuery({
    queryKey: ['device-active-sessions'],
    queryFn: () => mobileApi.getActiveSessions(),
    refetchInterval: 60_000,
  });

  useEffect(() => {
    if (!sessionsQuery.data) return;
    sessionCacheRef.current.update(sessionsQuery.data.items, Date.now());
    setActiveSessions(sessionsQuery.data.items);
    supervisorRef.current?.refresh();
  }, [sessionsQuery.data, setActiveSessions]);

  useEffect(() => {
    const syncTime = () => {
      void timeSyncRef.current
        .syncServerTime(
          async () => (await mobileApi.getTime()).serverTimeMs,
          () => Date.now(),
        )
        .catch(() => {
          // keep cached offset if offline
        });
    };
    syncTime();
    const timer = setInterval(syncTime, 10 * 60 * 1000);
    const appSub = AppState.addEventListener('change', (next) => {
      if (next === 'active') {
        syncTime();
        void sessionsQuery.refetch();
      }
    });
    return () => {
      clearInterval(timer);
      appSub.remove();
    };
  }, [sessionsQuery]);

  useEffect(() => {
    const clockTimer = setInterval(() => {
      setNowMs(Date.now());
    }, 15_000);
    return () => {
      clearInterval(clockTimer);
    };
  }, []);

  useEffect(() => {
    const life = { active: true };
    const scanner = createBlePlxScanner();
    const unsubBt = subscribeBluetoothState(scanner, (nextBt) => {
      if (!life.active) return;
      setBtState(nextBt);
      if (prevBtRef.current !== nextBt) {
        if (nextBt === 'off') {
          hbRef.current.pushEvent({ type: 'bt_off', at: new Date().toISOString() });
          void notifyBluetoothOff();
        } else if (nextBt === 'on') {
          hbRef.current.pushEvent({ type: 'bt_on', at: new Date().toISOString() });
        }
        prevBtRef.current = nextBt;
      }
    });

    void (async () => {
      const store = await createSqliteQueueStore();
      if (!life.active) return;
      const queue = new SightingQueue(store);
      queueRef.current = queue;
      setQueuedCount(await queue.count());

      const perm = await checkBlePermissions('trainee');
      setPermissions(perm.status);

      const supervisor = new ScanSupervisor({
        scanner,
        platform: 'android',
        nowMs: () => timeSyncRef.current.serverNow(Date.now()),
        getAppState: () => (AppState.currentState === 'active' ? 'fg' : 'bg'),
        getWindows: () => sessionCacheRef.current.toScanWindows(Date.now()),
        onSighting: (sighting) => {
          const item = {
            sessionShortId: sighting.sessionShortId,
            slot: sighting.slot,
            ...(sighting.verified ? { token: sighting.tokenHex } : {}),
            rssi: sighting.rssi,
            verified: sighting.verified,
            source: sighting.source,
            appState: sighting.appState,
          };
          markSightingSeen(Date.now());
          void (async () => {
            await queue.enqueue(item, Date.now());
            setQueuedCount(await queue.count());
            try {
              const res = await flushQueue(queue, mobileApi.uploadSightings, Date.now());
              setQueuedCount(res.remaining);
            } catch {
              // offline: retained in SQLite queue (C5)
            }
          })();
        },
        onStateChange: ({ scanning }) => {
          if (scanning) void startForegroundService('trainee_scan');
          else void stopForegroundService();
        },
      });
      supervisorRef.current = supervisor;
      supervisor.start();
    })();

    const hbTimer = setInterval(() => {
      void hbRef.current
        .sendDeviceHeartbeat(
          {
            btState: useDeviceHealthStore.getState().btState,
            permissions: useDeviceHealthStore.getState().permissions,
            batterySaver: false,
            appState: AppState.currentState === 'active' ? 'fg' : 'bg',
          },
          mobileApi.sendDeviceHeartbeat,
        )
        .catch(() => {
          // retry next cycle
        });
      const q = queueRef.current;
      if (q) {
        void flushQueue(q, mobileApi.uploadSightings, Date.now())
          .then((r) => {
            setQueuedCount(r.remaining);
          })
          .catch(() => {
            // offline
          });
      }
    }, 60_000);

    return () => {
      life.active = false;
      clearInterval(hbTimer);
      unsubBt();
      supervisorRef.current?.stop();
      scanner.destroy();
      void stopForegroundService();
    };
  }, [markSightingSeen, setBtState, setPermissions, setQueuedCount]);

  const homeState = deriveTraineeHomeState({
    updateRequired,
    btState,
    activeSessions,
    lastSeenAtMs,
    nowMs,
  });

  const currentLive = activeSessions.find((s) => s.state === 'live');
  const nextSession = activeSessions[0] ?? null;

  const submitRelayCode = async () => {
    if (!currentLive) return;
    setRelayMsg(null);
    try {
      await mobileApi.verifyRelayCode(currentLive.shortId, relayCode.trim());
      setRelayMsg('Verification code confirmed.');
      setRelayCode('');
    } catch (err) {
      setRelayMsg(err instanceof Error ? err.message : 'Verification failed.');
    }
  };

  return (
    <ScreenShell>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text style={{ color: tokens.text, fontSize: 16, fontWeight: '600' }}>Presence</Text>
        <GlassButton
          label="Fix issues"
          onPress={() => {
            router.push('/(trainee)/fix-issues');
          }}
        />
      </View>

      {btState === 'off' ? (
        <Banner text="Bluetooth is off. Turn on Bluetooth to be counted." />
      ) : null}
      {permissions !== 'granted' && permissions !== 'unknown' ? (
        <Banner text="Bluetooth permission is missing. Open Fix issues to restore it." />
      ) : null}

      <GlassCard>
        <Text style={{ color: tokens.text2, fontSize: 12, textTransform: 'uppercase' }}>
          Current status
        </Text>
        <Text
          accessibilityRole="header"
          style={{ color: tokens.text, fontSize: 34, fontWeight: '600' }}
        >
          {homeState}
        </Text>
        <Text style={{ color: tokens.text2, fontSize: 14 }}>
          {lastSeenAtMs
            ? `Last seen: ${new Date(lastSeenAtMs).toLocaleTimeString()}`
            : 'No beacon sighting recorded in the current window yet.'}
        </Text>
        {queuedCount > 0 ? (
          <Text style={{ color: tokens.text2, fontSize: 13 }}>
            {queuedCount} {queuedCount === 1 ? 'sighting' : 'sightings'} waiting to sync
          </Text>
        ) : null}
      </GlassCard>

      {currentLive ? (
        <GlassCard>
          <Text style={{ color: tokens.text, fontSize: 17, fontWeight: '600' }}>
            On-screen code check
          </Text>
          <Text style={{ color: tokens.text2, fontSize: 13 }}>
            {currentLive.requireRelayCode
              ? 'Required by your cohort: enter the 6-digit code shown on the trainer screen.'
              : 'Optional: enter the 6-digit code shown on the trainer screen to confirm room presence.'}
          </Text>
          <GlassInput
            label="6-digit code"
            keyboardType="number-pad"
            maxLength={RELAY_CODE_DIGITS}
            value={relayCode}
            onChangeText={setRelayCode}
            placeholder="000000"
          />
          {relayMsg ? <Text style={{ color: tokens.text2, fontSize: 13 }}>{relayMsg}</Text> : null}
          <GlassButton
            label="Submit code"
            variant="primary"
            disabled={relayCode.trim().length !== RELAY_CODE_DIGITS}
            onPress={() => void submitRelayCode()}
          />
        </GlassCard>
      ) : null}

      <GlassCard>
        <Text style={{ color: tokens.text2, fontSize: 12, textTransform: 'uppercase' }}>
          Next session
        </Text>
        {nextSession ? (
          <>
            <Text style={{ color: tokens.text, fontSize: 18, fontWeight: '600' }}>
              {nextSession.title}
            </Text>
            <Text style={{ color: tokens.text2, fontSize: 13 }}>
              Scan window: {new Date(nextSession.scanFrom).toLocaleTimeString()} –{' '}
              {new Date(nextSession.scanUntil).toLocaleTimeString()}
            </Text>
          </>
        ) : (
          <Text style={{ color: tokens.text2, fontSize: 14 }}>
            No active or upcoming sessions within the next 60 minutes.
          </Text>
        )}
      </GlassCard>
    </ScreenShell>
  );
}
