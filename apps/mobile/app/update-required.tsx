import { Linking, Text } from 'react-native';
import { GlassButton, GlassCard, ScreenShell } from '../src/ui/components/Glass';
import { getThemeTokens } from '../src/ui/theme/tokens';
import { useDeviceHealthStore } from '../src/state/stores';

export default function UpdateRequiredScreen() {
  const theme = useDeviceHealthStore((s) => s.theme);
  const tokens = getThemeTokens(theme);

  return (
    <ScreenShell>
      <GlassCard>
        <Text style={{ color: tokens.text, fontSize: 28, fontWeight: '600' }}>Update required</Text>
        <Text style={{ color: tokens.text2, fontSize: 15, lineHeight: 22 }}>
          This version of Presence is no longer supported by your server. Please install the latest
          app update to continue recording attendance.
        </Text>
        <GlassButton
          label="Open App Store / Play Store"
          variant="primary"
          onPress={() => {
            void Linking.openSettings();
          }}
        />
      </GlassCard>
    </ScreenShell>
  );
}
