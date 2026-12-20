import { Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { GlassButton, GlassCard, ScreenShell } from '../../src/ui/components/Glass';
import { getThemeTokens } from '../../src/ui/theme/tokens';
import { useDeviceHealthStore } from '../../src/state/stores';

export default function WelcomeScreen() {
  const router = useRouter();
  const theme = useDeviceHealthStore((s) => s.theme);
  const tokens = getThemeTokens(theme);

  return (
    <ScreenShell>
      <View style={{ paddingTop: 24, gap: 8 }}>
        <Text style={{ color: tokens.text, fontSize: 36, fontWeight: '600' }}>Presence</Text>
        <Text style={{ color: tokens.text2, fontSize: 15, lineHeight: 22 }}>
          Proximity attendance using Bluetooth Low Energy. No location, MAC addresses, or contacts
          are collected.
        </Text>
      </View>

      <GlassCard>
        <Text style={{ color: tokens.text, fontSize: 20, fontWeight: '600' }}>Get started</Text>
        <Text style={{ color: tokens.text2, fontSize: 14, lineHeight: 20 }}>
          Choose your role to continue.
        </Text>
        <GlassButton
          label="I'm a trainee"
          variant="primary"
          onPress={() => {
            router.push('/(auth)/enroll');
          }}
        />
        <GlassButton
          label="I'm a trainer"
          onPress={() => {
            router.push('/(auth)/trainer-login');
          }}
        />
      </GlassCard>
    </ScreenShell>
  );
}
