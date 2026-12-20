import { useState } from 'react';
import { Platform, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as Device from 'expo-device';
import { mobileApi } from '../../../src/api/endpoints';
import { setStoredBeaconCredentials } from '../../../src/storage/secure';
import { useDeviceHealthStore, useSessionStore } from '../../../src/state/stores';
import {
  Banner,
  GlassButton,
  GlassCard,
  GlassInput,
  LiveDot,
  ScreenShell,
} from '../../../src/ui/components/Glass';
import { getThemeTokens } from '../../../src/ui/theme/tokens';

export default function TrainerSessionDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const theme = useDeviceHealthStore((s) => s.theme);
  const tokens = getThemeTokens(theme);
  const beaconHealth = useSessionStore((s) => s.beaconHealth);
  const setActiveBeacon = useSessionStore((s) => s.setActiveBeacon);

  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'detected' | 'not_detected' | 'bt_off'>('all');
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [extId, setExtId] = useState('');
  const [fullName, setFullName] = useState('');
  const [newCode, setNewCode] = useState<string | null>(null);
  const [breakOpen, setBreakOpen] = useState(false);
  const [breakLabel, setBreakLabel] = useState('Short break');
  const [breakMins, setBreakMins] = useState('10');
  const [error, setError] = useState<string | null>(null);

  const detailQuery = useQuery({
    queryKey: ['trainer-session', id],
    enabled: Boolean(id),
    queryFn: () => mobileApi.getTrainerSession(id),
  });

  const liveQuery = useQuery({
    queryKey: ['trainer-live', id],
    enabled: Boolean(id),
    queryFn: () => mobileApi.getLiveRoster(id),
    refetchInterval: 5_000,
  });

  const session = detailQuery.data;
  const live = liveQuery.data;

  const refreshAll = async () => {
    await qc.invalidateQueries({ queryKey: ['trainer-session', id] });
    await qc.invalidateQueries({ queryKey: ['trainer-live', id] });
  };

  const handleLifecycle = async (action: 'pause' | 'resume' | 'end') => {
    if (!id) return;
    setError(null);
    if (action === 'pause') await mobileApi.pauseSession(id);
    if (action === 'resume') await mobileApi.resumeSession(id);
    if (action === 'end') await mobileApi.endSession(id);
    await refreshAll();
  };

  const handleTakeover = async () => {
    if (!id || !session) return;
    setError(null);
    try {
      const res = await mobileApi.takeoverBeacon(id, {
        platform: Platform.OS === 'ios' ? 'ios' : 'android',
        ...(Device.modelName ? { beaconDeviceLabel: Device.modelName } : {}),
      });
      const creds = {
        sessionId: id,
        shortId: res.shortId,
        sessionSecretBase64: res.sessionSecretBase64,
        hostToken: res.hostToken,
        title: session.title,
      };
      await setStoredBeaconCredentials(creds);
      setActiveBeacon(creds);
      router.push('/(trainer)/beacon');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Beacon takeover failed.');
    }
  };

  const handleQuickAdd = async () => {
    if (!session) return;
    setError(null);
    const res = await mobileApi.quickAddTrainee(session.cohortId, {
      externalId: extId.trim(),
      fullName: fullName.trim(),
    });
    setNewCode(`${res.trainee.fullName}: ${res.enrollmentCode.code}`);
    setExtId('');
    setFullName('');
    setQuickAddOpen(false);
    await refreshAll();
  };

  const handleAddBreak = async () => {
    if (!id) return;
    const mins = Math.max(1, Number(breakMins) || 10);
    const now = Date.now();
    await mobileApi.addBreak(id, {
      startsAt: new Date(now).toISOString(),
      endsAt: new Date(now + mins * 60_000).toISOString(),
      label: breakLabel.trim() || 'Break',
    });
    setBreakOpen(false);
    await refreshAll();
  };

  const roster = (live?.roster ?? []).filter((r) => {
    const q = search.trim().toLowerCase();
    if (q && !r.fullName.toLowerCase().includes(q) && !r.externalId.toLowerCase().includes(q)) {
      return false;
    }
    if (filter === 'all') return true;
    return r.liveState === filter;
  });

  return (
    <ScreenShell>
      <Text style={{ color: tokens.text, fontSize: 24, fontWeight: '600' }}>
        {session?.title ?? 'Session'}
      </Text>
      {error ? <Banner text={error} /> : null}
      {live?.beaconSilent ? (
        <Banner text="Beacon silent — no heartbeat received from the beacon host." />
      ) : null}

      <GlassCard>
        <Text style={{ color: tokens.text, fontSize: 16, fontWeight: '600' }}>
          Beacon health: {beaconHealth.toUpperCase()} · State: {session?.state ?? '—'}
        </Text>
        {live?.currentRelayCode ? (
          <Text style={{ color: tokens.text, fontSize: 26, fontWeight: '700', letterSpacing: 4 }}>
            Code: {live.currentRelayCode.code}
          </Text>
        ) : null}
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          {session?.state === 'live' ? (
            <>
              <GlassButton label="Pause" onPress={() => void handleLifecycle('pause')} />
              <GlassButton
                label="End"
                variant="destructive"
                onPress={() => void handleLifecycle('end')}
              />
            </>
          ) : null}
          {session?.state === 'paused' ? (
            <GlassButton
              label="Resume"
              variant="primary"
              onPress={() => void handleLifecycle('resume')}
            />
          ) : null}
          {(session?.state === 'live' || session?.state === 'paused') &&
          Platform.OS === 'android' ? (
            <GlassButton label="Take over beacon" onPress={() => void handleTakeover()} />
          ) : null}
          <GlassButton
            label="Add break"
            onPress={() => {
              setBreakOpen((v) => !v);
            }}
          />
          <GlassButton
            label="Quick-add trainee"
            onPress={() => {
              setQuickAddOpen((v) => !v);
            }}
          />
        </View>
      </GlassCard>

      {breakOpen ? (
        <GlassCard>
          <Text style={{ color: tokens.text, fontSize: 16, fontWeight: '600' }}>
            Schedule break
          </Text>
          <GlassInput label="Label" value={breakLabel} onChangeText={setBreakLabel} />
          <GlassInput
            label="Duration (minutes)"
            value={breakMins}
            onChangeText={setBreakMins}
            keyboardType="number-pad"
          />
          <GlassButton label="Save break" variant="primary" onPress={() => void handleAddBreak()} />
        </GlassCard>
      ) : null}

      {quickAddOpen ? (
        <GlassCard>
          <Text style={{ color: tokens.text, fontSize: 16, fontWeight: '600' }}>
            Quick-add walk-in
          </Text>
          <GlassInput
            label="External ID"
            value={extId}
            onChangeText={setExtId}
            placeholder="TRN-099"
          />
          <GlassInput
            label="Full name"
            value={fullName}
            onChangeText={setFullName}
            placeholder="Samira Rao"
          />
          <GlassButton
            label="Add & issue code"
            variant="primary"
            onPress={() => void handleQuickAdd()}
          />
        </GlassCard>
      ) : null}

      {newCode ? <Banner text={`New enrollment code — ${newCode}`} /> : null}

      <GlassCard>
        <Text style={{ color: tokens.text, fontSize: 16, fontWeight: '600' }}>
          Live roster ({live?.counts.detected ?? 0} detected / {live?.roster.length ?? 0} total)
        </Text>
        <GlassInput
          label="Search trainee"
          value={search}
          onChangeText={setSearch}
          placeholder="Name or ID"
        />
        <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
          {(['all', 'detected', 'not_detected', 'bt_off'] as const).map((f) => (
            <GlassButton
              key={f}
              label={f.replace('_', ' ')}
              variant={filter === f ? 'primary' : 'secondary'}
              onPress={() => {
                setFilter(f);
              }}
            />
          ))}
        </View>
        {roster.map((r) => (
          <View
            key={r.traineeId}
            style={{
              flexDirection: 'row',
              justifyContent: 'space-between',
              alignItems: 'center',
              paddingVertical: 8,
              borderTopWidth: 1,
              borderTopColor: tokens.glassBorder,
            }}
          >
            <View>
              <Text style={{ color: tokens.text, fontSize: 15, fontWeight: '500' }}>
                {r.fullName}
              </Text>
              <Text style={{ color: tokens.text2, fontSize: 12 }}>{r.externalId}</Text>
            </View>
            <LiveDot state={r.liveState} />
          </View>
        ))}
      </GlassCard>
    </ScreenShell>
  );
}
