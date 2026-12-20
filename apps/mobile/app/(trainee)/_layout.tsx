import { Tabs } from 'expo-router';
import { getThemeTokens } from '../../src/ui/theme/tokens';
import { useDeviceHealthStore } from '../../src/state/stores';

export default function TraineeLayout() {
  const theme = useDeviceHealthStore((s) => s.theme);
  const tokens = getThemeTokens(theme);

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarStyle: {
          backgroundColor: tokens.bgElev,
          borderTopColor: tokens.glassBorder,
        },
        tabBarActiveTintColor: tokens.text,
        tabBarInactiveTintColor: tokens.text3,
      }}
    >
      <Tabs.Screen name="home" options={{ title: 'Home' }} />
      <Tabs.Screen name="history" options={{ title: 'History' }} />
      <Tabs.Screen name="settings" options={{ title: 'Settings' }} />
      <Tabs.Screen name="fix-issues" options={{ href: null, title: 'Fix issues' }} />
    </Tabs>
  );
}
