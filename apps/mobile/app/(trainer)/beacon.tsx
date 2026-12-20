import { useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { mobileApi } from '../../src/api/endpoints';
import { createNativeBleAdvertiser } from '../../src/ble/advertiser';
import { BeaconLoop } from '../../src/ble/beaconLoop';
import {
  startForegroundService,
  stopForegroundService,
} from '../../src/platform/foregroundService';
import { disableBeaconKeepAwake, enableBeaconKeepAwake } from '../../src/platform/keepAwake';
import { setStoredBeaconCredentials } from '../../src/storage/secure';
import { ServerTimeSync } from '../../src/sync/timeSync';
import { useDeviceHealthStore, useSessionStore } from '../../src/state/stores';
import { Banner, GlassButton, GlassCard, ScreenShell } from '../../src/ui/components/Glass';
import { getThemeTokens } from '../../src/ui/theme/tokens';

function decodeBase64Bytes(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }
  const bin = globalThis.atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

export default function TrainerBeaconScreen() {
  const router = useRouter();
  const theme = useDeviceHealthStore((s) => s.theme);
  const tokens = getThemeTokens(theme);

  const activeBeacon = useSessionStore((s) => s.activeBeacon);
  const beaconHealth = useSessionStore((s) => s.beaconHealth);
  const currentRelayCode = useSessionStore((s) => s.currentRelayCode);
  const setActiveBeacon = useSessionStore((s) => s.setActiveBeacon);
  const setBeaconState = useSessionStore((s) => s.setBeaconState);

  const [lastSlot, setLastSlot] = useState<number | null>(null);
  const [batteryPct] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const loopRef = useRef<BeaconLoop | null>(null);
  const timeSyncRef = useRef(new ServerTimeSync());

  useEffect(() => {
    if (!activeBeacon) return;
    let mounted = true;
    const advertiser = createNativeBleAdvertiser();
    const secret = decodeBase64Bytes(activeBeacon.sessionSecretBase64);

    void enableBeaconKeepAwake();
    void startForegroundService('trainer_beacon');
    void timeSyncRef.current
      .syncServerTime(
        async () => (await mobileApi.getTime()).serverTimeMs,
        () => Date.now(),
      )
      .catch(() => {
        // fallback to local clock offset if offline (F2)
      });

    const loop = new BeaconLoop({
      shortId: activeBeacon.shortId,
      sessionSecret: secret,
      advertiser,
      nowMs: () => timeSyncRef.current.serverNow(Date.now()),
      onSnapshot: (snap) => {
        if (!mounted) return;
        setBeaconState(snap.health, snap.relayCode);
        setLastSlot(snap.lastSlot);
        if (snap.errors.length > 0) setErrorMsg(snap.errors.join(', '));
      },
    });
    loopRef.current = loop;
    void loop.start().catch((err: unknown) => {
      if (mounted) setErrorMsg(err instanceof Error ? err.message : 'Unable to start beacon.');
    });

    const hbTimer = setInterval(() => {
      const snap = loop.getSnapshot();
      void mobileApi
        .sendBeaconHeartbeat(activeBeacon.sessionId, {
          advertising: snap.health === 'live',
          lastSlot: snap.lastSlot,
          errors: snap.errors,
          hostToken: activeBeacon.hostToken,
        })
        .then((res) => {
          if (res.superseded) {
            void loop.stop('superseded');
            setErrorMsg('Another trainer device took over this beacon.');
          }
        })
        .catch(() => {
          // Offline: BeaconLoop keeps rotating from local secret + offset (F2)
        });
    }, 30_000);

    return () => {
      mounted = false;
      clearInterval(hbTimer);
      void loop.stop('off');
      disableBeaconKeepAwake();
      void stopForegroundService();
    };
  }, [activeBeacon, setBeaconState]);

  const stopAndExit = async () => {
    await loopRef.current?.stop('off');
    await setStoredBeaconCredentials(null);
    setActiveBeacon(null);
    router.back();
  };

  return (
    <ScreenShell>
      <Text style={{ color: tokens.text, fontSize: 28, fontWeight: '600' }}>Beacon live</Text>
      <Banner text="Keep the phone plugged in while hosting the session beacon." />
      {batteryPct !== null && batteryPct < 20 ? (
        <Banner
          text={`Low battery (${batteryPct}%). Plug in immediately or hand over the beacon.`}
        />
      ) : null}
      {errorMsg ? <Banner text={errorMsg} /> : null}

      <GlassCard>
        <Text style={{ color: tokens.text2, fontSize: 12, textTransform: 'uppercase' }}>
          {activeBeacon?.title ?? 'Session'}
        </Text>
        <Text style={{ color: tokens.text, fontSize: 24, fontWeight: '600' }}>
          Status: {beaconHealth.toUpperCase()}
        </Text>
        <Text style={{ color: tokens.text2, fontSize: 13 }}>
          Last advertised slot: {lastSlot ?? '—'}
        </Text>
      </GlassCard>

      {currentRelayCode ? (
        <GlassCard>
          <Text style={{ color: tokens.text2, fontSize: 12, textTransform: 'uppercase' }}>
            On-screen 30-second verification code
          </Text>
          <View style={{ paddingVertical: 8 }}>
            <Text style={{ color: tokens.text, fontSize: 44, fontWeight: '700', letterSpacing: 6 }}>
              {currentRelayCode}
            </Text>
          </View>
        </GlassCard>
      ) : null}

      <GlassButton
        label="Stop beacon on this device"
        variant="destructive"
        onPress={() => void stopAndExit()}
      />
    </ScreenShell>
  );
}
