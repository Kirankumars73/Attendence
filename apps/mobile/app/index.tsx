import { Redirect } from 'expo-router';
import { useAuthStore, useDeviceHealthStore } from '../src/state/stores';

export default function IndexScreen() {
  const role = useAuthStore((s) => s.role);
  const updateRequired = useDeviceHealthStore((s) => s.updateRequired);

  if (updateRequired) return <Redirect href="/update-required" />;
  if (role === 'trainee') return <Redirect href="/(trainee)/home" />;
  if (role === 'trainer') return <Redirect href="/(trainer)/sessions" />;
  return <Redirect href="/(auth)/welcome" />;
}
