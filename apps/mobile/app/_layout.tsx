import { useEffect } from 'react';
import { AppState } from 'react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Stack, useRouter } from 'expo-router';
import * as Network from 'expo-network';
import { setOnUpgradeRequired } from '../src/api/client';
import {
  getBatteryHintsSeen,
  getDeviceToken,
  getReduceTransparency,
  getStoredBeaconCredentials,
  getTrainerAuth,
} from '../src/storage/secure';
import { useAuthStore, useDeviceHealthStore, useSessionStore } from '../src/state/stores';

const queryClient = new QueryClient();

export default function RootLayout() {
  const router = useRouter();
  const setTraineeToken = useAuthStore((s) => s.setTraineeToken);
  const setTrainer = useAuthStore((s) => s.setTrainer);
  const setActiveBeacon = useSessionStore((s) => s.setActiveBeacon);
  const setUpdateRequired = useDeviceHealthStore((s) => s.setUpdateRequired);
  const setNetworkOnline = useDeviceHealthStore((s) => s.setNetworkOnline);
  const setBatteryHintsSeen = useDeviceHealthStore((s) => s.setBatteryHintsSeen);
  const setReduceTransparency = useDeviceHealthStore((s) => s.setReduceTransparency);

  useEffect(() => {
    setOnUpgradeRequired(() => {
      setUpdateRequired(true);
      router.replace('/update-required');
    });
    return () => {
      setOnUpgradeRequired(null);
    };
  }, [router, setUpdateRequired]);

  useEffect(() => {
    void (async () => {
      const [deviceToken, trainerAuth, beacon, hintsSeen, reduce] = await Promise.all([
        getDeviceToken(),
        getTrainerAuth(),
        getStoredBeaconCredentials(),
        getBatteryHintsSeen(),
        getReduceTransparency(),
      ]);
      if (deviceToken) setTraineeToken(deviceToken);
      else if (trainerAuth) setTrainer(trainerAuth);
      if (beacon) setActiveBeacon(beacon);
      setBatteryHintsSeen(hintsSeen);
      setReduceTransparency(reduce);
    })();
  }, [setActiveBeacon, setBatteryHintsSeen, setReduceTransparency, setTraineeToken, setTrainer]);

  useEffect(() => {
    const syncNetwork = async () => {
      const state = await Network.getNetworkStateAsync();
      setNetworkOnline(Boolean(state.isConnected));
    };
    void syncNetwork();
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') void syncNetwork();
    });
    return () => {
      sub.remove();
    };
  }, [setNetworkOnline]);

  return (
    <QueryClientProvider client={queryClient}>
      <Stack screenOptions={{ headerShown: false }} />
    </QueryClientProvider>
  );
}
