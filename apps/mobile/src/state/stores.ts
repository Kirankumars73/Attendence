import { create } from 'zustand';
import type { BtAdapterState } from '../ble/bluetoothState';
import type { PermissionStatus } from '../ble/permissionsCore';
import type { ActiveSessionDto } from '../sync/sessionCache';
import type { StoredBeaconCredentials, TrainerAuthStored } from '../storage/secure';

export type TraineeHomeState =
  | 'Detected'
  | 'Searching'
  | 'Bluetooth off'
  | 'No session'
  | 'Beacon not found'
  | 'Update required';

interface AuthState {
  role: 'none' | 'trainee' | 'trainer';
  deviceToken: string | null;
  trainerAuth: TrainerAuthStored | null;
  setTraineeToken: (token: string | null) => void;
  setTrainer: (auth: TrainerAuthStored | null) => void;
  reset: () => void;
}

export const useAuthStore = create<AuthState>((set) => ({
  role: 'none',
  deviceToken: null,
  trainerAuth: null,
  setTraineeToken: (deviceToken) => {
    set({
      deviceToken,
      role: deviceToken ? 'trainee' : 'none',
    });
  },
  setTrainer: (trainerAuth) => {
    set({
      trainerAuth,
      role: trainerAuth ? 'trainer' : 'none',
    });
  },
  reset: () => {
    set({ role: 'none', deviceToken: null, trainerAuth: null });
  },
}));

interface SessionState {
  activeSessions: ActiveSessionDto[];
  lastSeenAtMs: number | null;
  queuedCount: number;
  activeBeacon: StoredBeaconCredentials | null;
  beaconHealth: 'off' | 'live' | 'degraded' | 'superseded';
  currentRelayCode: string | null;
  setActiveSessions: (sessions: ActiveSessionDto[]) => void;
  markSightingSeen: (atMs: number) => void;
  setQueuedCount: (count: number) => void;
  setActiveBeacon: (creds: StoredBeaconCredentials | null) => void;
  setBeaconState: (
    health: 'off' | 'live' | 'degraded' | 'superseded',
    relayCode: string | null,
  ) => void;
}

export const useSessionStore = create<SessionState>((set) => ({
  activeSessions: [],
  lastSeenAtMs: null,
  queuedCount: 0,
  activeBeacon: null,
  beaconHealth: 'off',
  currentRelayCode: null,
  setActiveSessions: (activeSessions) => {
    set({ activeSessions });
  },
  markSightingSeen: (lastSeenAtMs) => {
    set({ lastSeenAtMs });
  },
  setQueuedCount: (queuedCount) => {
    set({ queuedCount });
  },
  setActiveBeacon: (activeBeacon) => {
    set({ activeBeacon });
  },
  setBeaconState: (beaconHealth, currentRelayCode) => {
    set({ beaconHealth, currentRelayCode });
  },
}));

interface DeviceHealthState {
  btState: BtAdapterState;
  permissions: PermissionStatus;
  notificationsEnabled: boolean;
  batteryHintsSeen: boolean;
  networkOnline: boolean;
  updateRequired: boolean;
  reduceTransparency: boolean;
  theme: 'dark' | 'light';
  setBtState: (btState: BtAdapterState) => void;
  setPermissions: (permissions: PermissionStatus) => void;
  setNotificationsEnabled: (notificationsEnabled: boolean) => void;
  setBatteryHintsSeen: (batteryHintsSeen: boolean) => void;
  setNetworkOnline: (networkOnline: boolean) => void;
  setUpdateRequired: (updateRequired: boolean) => void;
  setReduceTransparency: (reduceTransparency: boolean) => void;
  setTheme: (theme: 'dark' | 'light') => void;
}

export const useDeviceHealthStore = create<DeviceHealthState>((set) => ({
  btState: 'unknown',
  permissions: 'unknown',
  notificationsEnabled: false,
  batteryHintsSeen: false,
  networkOnline: true,
  updateRequired: false,
  reduceTransparency: false,
  theme: 'dark',
  setBtState: (btState) => {
    set({ btState });
  },
  setPermissions: (permissions) => {
    set({ permissions });
  },
  setNotificationsEnabled: (notificationsEnabled) => {
    set({ notificationsEnabled });
  },
  setBatteryHintsSeen: (batteryHintsSeen) => {
    set({ batteryHintsSeen });
  },
  setNetworkOnline: (networkOnline) => {
    set({ networkOnline });
  },
  setUpdateRequired: (updateRequired) => {
    set({ updateRequired });
  },
  setReduceTransparency: (reduceTransparency) => {
    set({ reduceTransparency });
  },
  setTheme: (theme) => {
    set({ theme });
  },
}));

export function deriveTraineeHomeState(params: {
  updateRequired: boolean;
  btState: BtAdapterState;
  activeSessions: ActiveSessionDto[];
  lastSeenAtMs: number | null;
  nowMs: number;
}): TraineeHomeState {
  if (params.updateRequired) return 'Update required';
  if (params.btState === 'off') return 'Bluetooth off';
  const liveOrOpen = params.activeSessions.some(
    (s) => s.state === 'live' || Date.parse(s.scanFrom) <= params.nowMs,
  );
  if (!liveOrOpen) return 'No session';
  if (params.lastSeenAtMs !== null && params.nowMs - params.lastSeenAtMs <= 120_000) {
    return 'Detected';
  }
  const hasLiveSession = params.activeSessions.some((s) => s.state === 'live');
  if (hasLiveSession && params.lastSeenAtMs === null) {
    return 'Searching';
  }
  if (params.lastSeenAtMs !== null && params.nowMs - params.lastSeenAtMs > 180_000) {
    return 'Beacon not found';
  }
  return 'Searching';
}
