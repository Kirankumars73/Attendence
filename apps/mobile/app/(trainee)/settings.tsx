import { useState } from 'react';
import { Switch, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CONSENT_VERSION } from '@presence/shared';
import { getAppVersion } from '../../src/api/client';
import { mobileApi } from '../../src/api/endpoints';
import { setDeviceToken, setReduceTransparency } from '../../src/storage/secure';
import { useAuthStore, useDeviceHealthStore } from '../../src/state/stores';
import { GlassButton, GlassCard, ScreenShell } from '../../src/ui/components/Glass';
import { getThemeTokens } from '../../src/ui/theme/tokens';

export default function TraineeSettingsScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const theme = useDeviceHealthStore((s) => s.theme);
  const reduceTransparency = useDeviceHealthStore((s) => s.reduceTransparency);
  const setTheme = useDeviceHealthStore((s) => s.setTheme);
  const setReduce = useDeviceHealthStore((s) => s.setReduceTransparency);
  const setTraineeToken = useAuthStore((s) => s.setTraineeToken);
  const tokens = getThemeTokens(theme);

  const [confirmLeave, setConfirmLeave] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const meQuery = useQuery({
    queryKey: ['device-me'],
    queryFn: () => mobileApi.getDeviceMe(),
  });

  const scan = meQuery.data?.scanSettings;

  const setIntervalPref = async (seconds: number | null) => {
    setMsg(null);
    await mobileApi.updateScanInterval(seconds);
    await qc.invalidateQueries({ queryKey: ['device-me'] });
    setMsg('Scan interval preference updated.');
  };

  const leaveProgramme = async () => {
    await mobileApi.leaveProgramme();
    await setDeviceToken(null);
    setTraineeToken(null);
    router.replace('/(auth)/welcome');
  };

  return (
    <ScreenShell>
      <Text style={{ color: tokens.text, fontSize: 28, fontWeight: '600' }}>Settings</Text>
      {msg ? <Text style={{ color: tokens.text2, fontSize: 13 }}>{msg}</Text> : null}

      <GlassCard>
        <Text style={{ color: tokens.text, fontSize: 17, fontWeight: '600' }}>
          Device & trainee
        </Text>
        <Text style={{ color: tokens.text2, fontSize: 14 }}>
          {meQuery.data?.trainee
            ? `${meQuery.data.trainee.fullName} (${meQuery.data.trainee.externalId})`
            : 'Loading...'}
        </Text>
        <Text style={{ color: tokens.text2, fontSize: 13 }}>
          Cohort: {meQuery.data?.cohort?.name ?? '—'} · App v{getAppVersion()}
        </Text>
      </GlassCard>

      {scan?.allowCustomScanInterval ? (
        <GlassCard>
          <Text style={{ color: tokens.text, fontSize: 17, fontWeight: '600' }}>
            Scan interval ({scan.effectiveScanIntervalS}s)
          </Text>
          <Text style={{ color: tokens.text2, fontSize: 13 }}>
            Allowed range: {scan.minScanIntervalS}s – {scan.maxScanIntervalS}s
          </Text>
          <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
            {[30, 60, 120]
              .filter((v) => v >= scan.minScanIntervalS && v <= scan.maxScanIntervalS)
              .map((sec) => (
                <GlassButton
                  key={sec}
                  label={`${sec}s`}
                  variant={scan.effectiveScanIntervalS === sec ? 'primary' : 'secondary'}
                  onPress={() => void setIntervalPref(sec)}
                />
              ))}
          </View>
        </GlassCard>
      ) : null}

      <GlassCard>
        <View
          style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}
        >
          <Text style={{ color: tokens.text, fontSize: 15 }}>Reduce transparency</Text>
          <Switch
            value={reduceTransparency}
            onValueChange={(v) => {
              setReduce(v);
              void setReduceTransparency(v);
            }}
          />
        </View>
        <GlassButton
          label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          onPress={() => {
            setTheme(theme === 'dark' ? 'light' : 'dark');
          }}
        />
        <GlassButton
          label="Open permission diagnostics"
          onPress={() => {
            router.push('/(trainee)/fix-issues');
          }}
        />
      </GlassCard>

      <GlassCard>
        <Text style={{ color: tokens.text, fontSize: 17, fontWeight: '600' }}>
          Privacy & consent ({CONSENT_VERSION})
        </Text>
        <Text style={{ color: tokens.text2, fontSize: 13, lineHeight: 19 }}>
          Presence collects only session-window BLE beacon sightings, RSSI, and device readiness. It
          never collects location, MAC addresses, contacts, or advertising IDs. Contact your
          programme administrator to export or erase your attendance data.
        </Text>
      </GlassCard>

      <GlassCard>
        {!confirmLeave ? (
          <GlassButton
            label="Leave programme"
            variant="destructive"
            onPress={() => {
              setConfirmLeave(true);
            }}
          />
        ) : (
          <>
            <Text style={{ color: tokens.text, fontSize: 14 }}>
              This revokes this device credential immediately. Your historical attendance records
              remain unless you request erasure.
            </Text>
            <GlassButton
              label="Confirm leave programme"
              variant="destructive"
              onPress={() => void leaveProgramme()}
            />
            <GlassButton
              label="Cancel"
              onPress={() => {
                setConfirmLeave(false);
              }}
            />
          </>
        )}
      </GlassCard>
    </ScreenShell>
  );
}
