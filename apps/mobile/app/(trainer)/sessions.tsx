import { useState } from 'react';
import { Platform, Pressable, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as Device from 'expo-device';
import {
  mobileApi,
  type TrainerSessionDetail,
  type TrainerSessionItem,
} from '../../src/api/endpoints';
import { setStoredBeaconCredentials, setTrainerAuth } from '../../src/storage/secure';
import { useAuthStore, useDeviceHealthStore, useSessionStore } from '../../src/state/stores';
import { Banner, GlassButton, GlassCard, ScreenShell } from '../../src/ui/components/Glass';
import { getThemeTokens } from '../../src/ui/theme/tokens';

export default function TrainerSessionsScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const theme = useDeviceHealthStore((s) => s.theme);
  const tokens = getThemeTokens(theme);
  const setTrainer = useAuthStore((s) => s.setTrainer);
  const setActiveBeacon = useSessionStore((s) => s.setActiveBeacon);

  const [confirmTarget, setConfirmTarget] = useState<TrainerSessionDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);

  const query = useQuery({
    queryKey: ['trainer-sessions'],
    queryFn: () => mobileApi.listTrainerSessions(),
  });

  const openConfirm = async (s: TrainerSessionItem) => {
    setError(null);
    const detail = await mobileApi.getTrainerSession(s.id);
    setConfirmTarget(detail);
  };

  const confirmStart = async () => {
    if (!confirmTarget) return;
    setError(null);
    setStarting(true);
    try {
      const platform = Platform.OS === 'ios' ? 'ios' : 'android';
      const res = await mobileApi.startSession(confirmTarget.id, {
        confirmed: true,
        platform,
        ...(Device.modelName ? { beaconDeviceLabel: Device.modelName } : {}),
      });
      const creds = {
        sessionId: res.session.id,
        shortId: res.beacon.shortId,
        sessionSecretBase64: res.beacon.sessionSecretBase64,
        hostToken: res.beacon.hostToken,
        title: res.session.title,
      };
      await setStoredBeaconCredentials(creds);
      setActiveBeacon(creds);
      setConfirmTarget(null);
      await qc.invalidateQueries({ queryKey: ['trainer-sessions'] });
      router.push('/(trainer)/beacon');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start session.');
    } finally {
      setStarting(false);
    }
  };

  const signOut = async () => {
    await setTrainerAuth(null);
    setTrainer(null);
    router.replace('/(auth)/welcome');
  };

  return (
    <ScreenShell>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text style={{ color: tokens.text, fontSize: 28, fontWeight: '600' }}>Sessions</Text>
        <GlassButton label="Sign out" onPress={() => void signOut()} />
      </View>

      {Platform.OS === 'ios' ? (
        <Banner text="iPhone cannot host a BLE beacon in v1. You can manage sessions and view the live roster here while an Android phone hosts the beacon." />
      ) : null}

      {error ? <Banner text={error} /> : null}

      {confirmTarget ? (
        <GlassCard>
          <Text style={{ color: tokens.text, fontSize: 18, fontWeight: '600' }}>
            Confirm start session
          </Text>
          <Text style={{ color: tokens.text2, fontSize: 14, lineHeight: 20 }}>
            Cohort: {confirmTarget.cohort.name}
            {'\n'}Session: {confirmTarget.title}
            {'\n'}Active trainees: {confirmTarget.traineeCount}
          </Text>
          <GlassButton
            label="Start & broadcast beacon"
            variant="primary"
            loading={starting}
            onPress={() => void confirmStart()}
          />
          <GlassButton
            label="Cancel"
            onPress={() => {
              setConfirmTarget(null);
            }}
          />
        </GlassCard>
      ) : null}

      {(query.data?.items ?? []).map((s) => (
        <Pressable
          key={s.id}
          onPress={() => {
            router.push(`/(trainer)/session/${s.id}`);
          }}
        >
          <GlassCard>
            <View
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <View style={{ flex: 1 }}>
                <Text style={{ color: tokens.text, fontSize: 17, fontWeight: '600' }}>
                  {s.title}
                </Text>
                <Text style={{ color: tokens.text2, fontSize: 13 }}>
                  {s.cohort.name} · {s.state.toUpperCase()}
                </Text>
              </View>
              {s.state === 'scheduled' ? (
                <GlassButton label="Start" variant="primary" onPress={() => void openConfirm(s)} />
              ) : null}
            </View>
          </GlassCard>
        </Pressable>
      ))}
    </ScreenShell>
  );
}
