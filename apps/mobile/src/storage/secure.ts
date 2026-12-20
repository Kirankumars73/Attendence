import * as SecureStore from 'expo-secure-store';

const KEYS = {
  DEVICE_TOKEN: 'presence.device_token',
  TRAINER_ACCESS: 'presence.trainer_access',
  TRAINER_REFRESH: 'presence.trainer_refresh',
  TRAINER_USER: 'presence.trainer_user',
  ACTIVE_BEACON: 'presence.active_beacon',
  BATTERY_HINTS_SEEN: 'presence.battery_hints_seen',
  THEME_PREF: 'presence.theme',
  REDUCE_TRANSPARENCY: 'presence.reduce_transparency',
} as const;

export interface TrainerAuthStored {
  accessToken: string;
  refreshToken: string;
  user: { id: string; email: string; name: string; role: 'admin' | 'trainer' };
}

export interface StoredBeaconCredentials {
  sessionId: string;
  shortId: string;
  sessionSecretBase64: string;
  hostToken: string;
  title: string;
}

export async function getDeviceToken(): Promise<string | null> {
  return SecureStore.getItemAsync(KEYS.DEVICE_TOKEN);
}

export async function setDeviceToken(token: string | null): Promise<void> {
  if (!token) {
    await SecureStore.deleteItemAsync(KEYS.DEVICE_TOKEN);
    return;
  }
  await SecureStore.setItemAsync(KEYS.DEVICE_TOKEN, token);
}

export async function getTrainerAuth(): Promise<TrainerAuthStored | null> {
  const [accessToken, refreshToken, userRaw] = await Promise.all([
    SecureStore.getItemAsync(KEYS.TRAINER_ACCESS),
    SecureStore.getItemAsync(KEYS.TRAINER_REFRESH),
    SecureStore.getItemAsync(KEYS.TRAINER_USER),
  ]);
  if (!accessToken || !refreshToken || !userRaw) return null;
  try {
    const user = JSON.parse(userRaw) as TrainerAuthStored['user'];
    return { accessToken, refreshToken, user };
  } catch {
    return null;
  }
}

export async function setTrainerAuth(auth: TrainerAuthStored | null): Promise<void> {
  if (!auth) {
    await Promise.all([
      SecureStore.deleteItemAsync(KEYS.TRAINER_ACCESS),
      SecureStore.deleteItemAsync(KEYS.TRAINER_REFRESH),
      SecureStore.deleteItemAsync(KEYS.TRAINER_USER),
    ]);
    return;
  }
  await Promise.all([
    SecureStore.setItemAsync(KEYS.TRAINER_ACCESS, auth.accessToken),
    SecureStore.setItemAsync(KEYS.TRAINER_REFRESH, auth.refreshToken),
    SecureStore.setItemAsync(KEYS.TRAINER_USER, JSON.stringify(auth.user)),
  ]);
}

export async function getStoredBeaconCredentials(): Promise<StoredBeaconCredentials | null> {
  const raw = await SecureStore.getItemAsync(KEYS.ACTIVE_BEACON);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as StoredBeaconCredentials;
  } catch {
    return null;
  }
}

export async function setStoredBeaconCredentials(
  creds: StoredBeaconCredentials | null,
): Promise<void> {
  if (!creds) {
    await SecureStore.deleteItemAsync(KEYS.ACTIVE_BEACON);
    return;
  }
  await SecureStore.setItemAsync(KEYS.ACTIVE_BEACON, JSON.stringify(creds));
}

export async function getBatteryHintsSeen(): Promise<boolean> {
  return (await SecureStore.getItemAsync(KEYS.BATTERY_HINTS_SEEN)) === '1';
}

export async function setBatteryHintsSeen(seen: boolean): Promise<void> {
  await SecureStore.setItemAsync(KEYS.BATTERY_HINTS_SEEN, seen ? '1' : '0');
}

export async function getReduceTransparency(): Promise<boolean> {
  return (await SecureStore.getItemAsync(KEYS.REDUCE_TRANSPARENCY)) === '1';
}

export async function setReduceTransparency(val: boolean): Promise<void> {
  await SecureStore.setItemAsync(KEYS.REDUCE_TRANSPARENCY, val ? '1' : '0');
}
