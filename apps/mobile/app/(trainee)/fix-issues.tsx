import { Platform, Text, View } from 'react-native';
import * as Network from 'expo-network';
import {
  checkBlePermissions,
  ensureBlePermissions,
  openSettingsDeepLink,
} from '../../src/ble/permissions';
import { getBatteryHintGuide, openBatterySettings } from '../../src/platform/batteryHints';
import { requestNotificationPermission } from '../../src/platform/notifications';
import { setBatteryHintsSeen } from '../../src/storage/secure';
import { useDeviceHealthStore } from '../../src/state/stores';
import { GlassButton, GlassCard, ScreenShell } from '../../src/ui/components/Glass';
import { getThemeTokens } from '../../src/ui/theme/tokens';

export default function FixIssuesScreen() {
  const theme = useDeviceHealthStore((s) => s.theme);
  const btState = useDeviceHealthStore((s) => s.btState);
  const permissions = useDeviceHealthStore((s) => s.permissions);
  const notificationsEnabled = useDeviceHealthStore((s) => s.notificationsEnabled);
  const batteryHintsSeen = useDeviceHealthStore((s) => s.batteryHintsSeen);
  const networkOnline = useDeviceHealthStore((s) => s.networkOnline);
  const updateRequired = useDeviceHealthStore((s) => s.updateRequired);
  const setPermissions = useDeviceHealthStore((s) => s.setPermissions);
  const setNotificationsEnabled = useDeviceHealthStore((s) => s.setNotificationsEnabled);
  const setBatterySeen = useDeviceHealthStore((s) => s.setBatteryHintsSeen);
  const setNetworkOnline = useDeviceHealthStore((s) => s.setNetworkOnline);
  const tokens = getThemeTokens(theme);

  const guide = getBatteryHintGuide();

  const rows = [
    { label: 'Bluetooth enabled', ok: btState === 'on', value: btState },
    { label: 'BLE permissions granted', ok: permissions === 'granted', value: permissions },
    {
      label: 'Notifications enabled',
      ok: notificationsEnabled,
      value: notificationsEnabled ? 'on' : 'off',
    },
    {
      label: 'Battery optimisation hints seen',
      ok: Platform.OS === 'ios' || batteryHintsSeen,
      value: Platform.OS === 'ios' ? 'N/A (iOS)' : batteryHintsSeen ? 'seen' : 'pending',
    },
    { label: 'Network reachable', ok: networkOnline, value: networkOnline ? 'online' : 'offline' },
    {
      label: 'App version supported',
      ok: !updateRequired,
      value: updateRequired ? 'upgrade required' : 'ok',
    },
  ];

  const recheck = async () => {
    const [perm, net] = await Promise.all([
      checkBlePermissions('trainee'),
      Network.getNetworkStateAsync(),
    ]);
    setPermissions(perm.status);
    setNetworkOnline(Boolean(net.isConnected));
  };

  return (
    <ScreenShell>
      <Text style={{ color: tokens.text, fontSize: 28, fontWeight: '600' }}>Fix issues</Text>

      <GlassCard>
        {rows.map((r) => (
          <View
            key={r.label}
            style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 6 }}
          >
            <Text style={{ color: tokens.text, fontSize: 14 }}>
              {r.ok ? '✓' : '×'} {r.label}
            </Text>
            <Text style={{ color: tokens.text2, fontSize: 13 }}>{r.value}</Text>
          </View>
        ))}
      </GlassCard>

      <GlassCard>
        <Text style={{ color: tokens.text, fontSize: 16, fontWeight: '600' }}>Quick actions</Text>
        <GlassButton
          label="Request Bluetooth permissions"
          variant="primary"
          onPress={() => {
            void ensureBlePermissions('trainee').then((res) => {
              setPermissions(res.status);
            });
          }}
        />
        <GlassButton
          label="Enable notifications"
          onPress={() => {
            void requestNotificationPermission().then(setNotificationsEnabled);
          }}
        />
        {Platform.OS === 'android' ? (
          <>
            <Text style={{ color: tokens.text2, fontSize: 13 }}>{guide.title}</Text>
            <GlassButton
              label="Open battery settings"
              onPress={() => {
                void openBatterySettings();
                void setBatteryHintsSeen(true);
                setBatterySeen(true);
              }}
            />
          </>
        ) : null}
        <GlassButton label="Open system settings" onPress={() => void openSettingsDeepLink()} />
        <GlassButton label="Re-check all" onPress={() => void recheck()} />
      </GlassCard>
    </ScreenShell>
  );
}
