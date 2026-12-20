import Constants from 'expo-constants';
import { Platform } from 'react-native';
import {
  getDeviceToken,
  getTrainerAuth,
  setTrainerAuth,
  type TrainerAuthStored,
} from '../storage/secure';

export class MobileApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'MobileApiError';
  }
}

export function getApiBaseUrl(): string {
  const extra = Constants.expoConfig?.extra as { apiUrl?: string } | undefined;
  const envUrl =
    typeof process.env.EXPO_PUBLIC_API_URL === 'string' ? process.env.EXPO_PUBLIC_API_URL : null;
  return extra?.apiUrl ?? envUrl ?? 'http://10.0.2.2:4000';
}

export function getAppVersion(): string {
  return Constants.expoConfig?.version ?? '1.0.0';
}

export function getPlatformHeader(): 'android' | 'ios' {
  return Platform.OS === 'ios' ? 'ios' : 'android';
}

let onUpgradeRequiredCb: (() => void) | null = null;
export function setOnUpgradeRequired(cb: (() => void) | null): void {
  onUpgradeRequiredCb = cb;
}

async function parseError(res: Response): Promise<MobileApiError> {
  try {
    const body = (await res.json()) as { code?: string; detail?: string; title?: string };
    return new MobileApiError(
      res.status,
      body.code ?? 'HTTP_ERROR',
      body.detail ?? body.title ?? `Request failed (${res.status})`,
    );
  } catch {
    return new MobileApiError(res.status, 'HTTP_ERROR', `Request failed (${res.status})`);
  }
}

async function refreshTrainerTokens(current: TrainerAuthStored): Promise<TrainerAuthStored | null> {
  const res = await fetch(`${getApiBaseUrl()}/v1/auth/refresh`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-App-Version': getAppVersion(),
      'X-Platform': getPlatformHeader(),
    },
    body: JSON.stringify({ refreshToken: current.refreshToken }),
  });
  if (!res.ok) {
    await setTrainerAuth(null);
    return null;
  }
  const data = (await res.json()) as {
    accessToken: string;
    refreshToken: string;
    user: TrainerAuthStored['user'];
  };
  const next: TrainerAuthStored = {
    accessToken: data.accessToken,
    refreshToken: data.refreshToken,
    user: data.user,
  };
  await setTrainerAuth(next);
  return next;
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit & { authMode?: 'none' | 'device' | 'trainer' } = {},
): Promise<T> {
  const { authMode = 'none', headers: customHeaders, ...rest } = options;
  const headers = new Headers(customHeaders);
  headers.set('X-App-Version', getAppVersion());
  headers.set('X-Platform', getPlatformHeader());
  if (rest.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  let trainerAuth: TrainerAuthStored | null = null;
  if (authMode === 'device') {
    const token = await getDeviceToken();
    if (token) headers.set('Authorization', `Device ${token}`);
  } else if (authMode === 'trainer') {
    trainerAuth = await getTrainerAuth();
    if (trainerAuth) headers.set('Authorization', `Bearer ${trainerAuth.accessToken}`);
  }

  const exec = (h: Headers) => fetch(`${getApiBaseUrl()}${path}`, { ...rest, headers: h });
  let res = await exec(headers);

  if (res.status === 401 && authMode === 'trainer' && trainerAuth) {
    const refreshed = await refreshTrainerTokens(trainerAuth);
    if (refreshed) {
      headers.set('Authorization', `Bearer ${refreshed.accessToken}`);
      res = await exec(headers);
    }
  }

  if (res.status === 426) {
    onUpgradeRequiredCb?.();
  }

  if (!res.ok) {
    throw await parseError(res);
  }
  if (res.status === 204) {
    return undefined as T;
  }
  return (await res.json()) as T;
}
