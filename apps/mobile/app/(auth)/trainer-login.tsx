import { useState } from 'react';
import { Text } from 'react-native';
import { useRouter } from 'expo-router';
import { mobileApi } from '../../src/api/endpoints';
import { setTrainerAuth } from '../../src/storage/secure';
import { useAuthStore, useDeviceHealthStore } from '../../src/state/stores';
import {
  Banner,
  GlassButton,
  GlassCard,
  GlassInput,
  ScreenShell,
} from '../../src/ui/components/Glass';
import { getThemeTokens } from '../../src/ui/theme/tokens';

export default function TrainerLoginScreen() {
  const router = useRouter();
  const theme = useDeviceHealthStore((s) => s.theme);
  const tokens = getThemeTokens(theme);
  const setTrainer = useAuthStore((s) => s.setTrainer);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleLogin = async () => {
    setError(null);
    setLoading(true);
    try {
      const res = await mobileApi.trainerLogin(email.trim(), password);
      await setTrainerAuth(res);
      setTrainer(res);
      router.replace('/(trainer)/sessions');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <ScreenShell>
      <Text style={{ color: tokens.text, fontSize: 28, fontWeight: '600' }}>Trainer sign in</Text>
      {error ? <Banner text={error} /> : null}
      <GlassCard>
        <GlassInput
          label="Email"
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          keyboardType="email-address"
          placeholder="trainer@presence.local"
        />
        <GlassInput
          label="Password"
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          placeholder="12+ characters"
        />
        <GlassButton
          label="Sign in"
          variant="primary"
          loading={loading}
          onPress={() => void handleLogin()}
        />
      </GlassCard>
    </ScreenShell>
  );
}
