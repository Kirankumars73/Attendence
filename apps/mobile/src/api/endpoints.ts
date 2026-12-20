import type { SightingItemInput, SightingItemResult } from '@presence/shared';
import type { BeaconHeartbeatPayload, DeviceHeartbeatPayload } from '../sync/heartbeat';
import type { ActiveSessionDto } from '../sync/sessionCache';
import { apiRequest } from './client';

export interface EnrollRedeemResponse {
  deviceToken: string;
  trainee: { id: string; name: string; externalId: string };
  cohort: { id: string; name: string };
}

export interface DeviceMeResponse {
  deviceId: string;
  platform: 'ios' | 'android';
  osVersion: string;
  apiLevel: number | null;
  trainee: { id: string; fullName: string; externalId: string } | null;
  cohort: { id: string; name: string; timezone: string } | null;
  consent: {
    currentVersion: string;
    acceptedVersion: string | null;
    consentedAt: string | null;
    required: boolean;
  };
  scanSettings: {
    allowCustomScanInterval: boolean;
    minScanIntervalS: number;
    maxScanIntervalS: number;
    defaultScanIntervalS: number;
    preferredScanIntervalS: number | null;
    effectiveScanIntervalS: number;
  };
  minimumAppVersion: string;
}

export interface DeviceAttendanceItem {
  session: {
    id: string;
    title: string;
    startedAt: string | null;
    endedAt: string | null;
    state: string;
  };
  status: 'present' | 'partial' | 'absent' | 'excused';
  percent: number;
  presentSeconds: number;
  activeSeconds: number;
  flags: string[];
  relayCodeVerified: boolean;
  intervals: Array<{ startsAt: string; endsAt: string }>;
}

export interface TrainerSessionItem {
  id: string;
  cohortId: string;
  title: string;
  scheduledStart: string;
  scheduledEnd: string;
  startedAt: string | null;
  endedAt: string | null;
  state: 'scheduled' | 'live' | 'paused' | 'ended' | 'finalized' | 'cancelled';
  shortId: string | null;
  cohort: { id: string; name: string; timezone: string };
}

export interface TrainerSessionDetail extends TrainerSessionItem {
  traineeCount: number;
  currentRelayCode: { code: string; slot: number } | null;
  breaks: Array<{ id: string; startsAt: string; endsAt: string; label: string }>;
}

export interface StartOrTakeoverBeaconResponse {
  shortId: string;
  secretKeyVersion: number;
  sessionSecretBase64: string;
  hostToken: string;
}

export interface LiveSnapshotResponse {
  sessionId: string;
  title: string;
  state: string;
  beaconSilent: boolean;
  requireRelayCode: boolean;
  currentRelayCode: { code: string; slot: number } | null;
  counts: {
    detected: number;
    recentlySeen: number;
    notDetected: number;
    btOff: number;
    noDevice: number;
    silentDevice: number;
  };
  roster: Array<{
    traineeId: string;
    externalId: string;
    fullName: string;
    liveState: string;
    lastSeenAt: string | null;
    rssi: number | null;
    relayCodeVerified: boolean;
  }>;
}

export const mobileApi = {
  getTime: () => apiRequest<{ serverTimeMs: number }>('/v1/time'),

  redeemEnrollmentCode: (input: {
    code: string;
    device: {
      platform: 'ios' | 'android';
      osVersion: string;
      apiLevel?: number;
      appVersion: string;
      modelLabel?: string;
    };
  }) =>
    apiRequest<EnrollRedeemResponse>('/v1/enroll/redeem', {
      method: 'POST',
      authMode: 'device', // sends existing Device header if bound so server blocks A8
      body: JSON.stringify(input),
    }),

  getDeviceMe: () => apiRequest<DeviceMeResponse>('/v1/device/me', { authMode: 'device' }),

  acceptConsent: (version: string) =>
    apiRequest<{ ok: boolean }>('/v1/device/consent', {
      method: 'POST',
      authMode: 'device',
      body: JSON.stringify({ version }),
    }),

  updateScanInterval: (preferredScanIntervalS: number | null) =>
    apiRequest<{ preferredScanIntervalS: number | null; effectiveScanIntervalS: number }>(
      '/v1/device/preferences',
      {
        method: 'PATCH',
        authMode: 'device',
        body: JSON.stringify({ preferredScanIntervalS }),
      },
    ),

  getActiveSessions: () =>
    apiRequest<{ serverTimeMs: number; items: ActiveSessionDto[] }>('/v1/device/active-sessions', {
      authMode: 'device',
    }),

  uploadSightings: (input: { clientBatchId: string; items: SightingItemInput[] }) =>
    apiRequest<{ results: SightingItemResult[] }>('/v1/device/sightings', {
      method: 'POST',
      authMode: 'device',
      body: JSON.stringify(input),
    }),

  verifyRelayCode: (sessionShortId: string, code: string) =>
    apiRequest<{ verified: boolean; verifiedAt: string }>('/v1/device/relay-code', {
      method: 'POST',
      authMode: 'device',
      body: JSON.stringify({ sessionShortId, code }),
    }),

  sendDeviceHeartbeat: (payload: DeviceHeartbeatPayload) =>
    apiRequest<{ ok: boolean; serverTimeMs: number }>('/v1/device/heartbeat', {
      method: 'POST',
      authMode: 'device',
      body: JSON.stringify(payload),
    }),

  getDeviceAttendance: () =>
    apiRequest<{ items: DeviceAttendanceItem[] }>('/v1/device/attendance', { authMode: 'device' }),

  leaveProgramme: () =>
    apiRequest<undefined>('/v1/device', { method: 'DELETE', authMode: 'device' }),

  trainerLogin: (email: string, password: string) =>
    apiRequest<{
      accessToken: string;
      refreshToken: string;
      user: { id: string; email: string; name: string; role: 'admin' | 'trainer' };
    }>('/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),

  listTrainerSessions: () =>
    apiRequest<{ items: TrainerSessionItem[] }>('/v1/sessions?limit=50', { authMode: 'trainer' }),

  getTrainerSession: (id: string) =>
    apiRequest<TrainerSessionDetail>(`/v1/sessions/${id}`, { authMode: 'trainer' }),

  startSession: (
    id: string,
    input: { confirmed: true; beaconDeviceLabel?: string; platform: 'android' | 'ios' },
  ) =>
    apiRequest<{ session: TrainerSessionItem; beacon: StartOrTakeoverBeaconResponse }>(
      `/v1/sessions/${id}/start`,
      {
        method: 'POST',
        authMode: 'trainer',
        body: JSON.stringify(input),
      },
    ),

  takeoverBeacon: (
    id: string,
    input: { beaconDeviceLabel?: string; platform: 'android' | 'ios' },
  ) =>
    apiRequest<StartOrTakeoverBeaconResponse>(`/v1/sessions/${id}/beacon/takeover`, {
      method: 'POST',
      authMode: 'trainer',
      body: JSON.stringify(input),
    }),

  sendBeaconHeartbeat: (id: string, payload: BeaconHeartbeatPayload) =>
    apiRequest<{ ok: boolean; superseded: boolean; serverTimeMs: number }>(
      `/v1/sessions/${id}/beacon/heartbeat`,
      {
        method: 'POST',
        authMode: 'trainer',
        body: JSON.stringify(payload),
      },
    ),

  pauseSession: (id: string) =>
    apiRequest(`/v1/sessions/${id}/pause`, { method: 'POST', authMode: 'trainer' }),

  resumeSession: (id: string) =>
    apiRequest(`/v1/sessions/${id}/resume`, { method: 'POST', authMode: 'trainer' }),

  endSession: (id: string) =>
    apiRequest(`/v1/sessions/${id}/end`, { method: 'POST', authMode: 'trainer' }),

  addBreak: (id: string, input: { startsAt: string; endsAt: string; label: string }) =>
    apiRequest(`/v1/sessions/${id}/breaks`, {
      method: 'POST',
      authMode: 'trainer',
      body: JSON.stringify(input),
    }),

  quickAddTrainee: (cohortId: string, input: { externalId: string; fullName: string }) =>
    apiRequest<{
      trainee: { id: string; externalId: string; fullName: string };
      enrollmentCode: { code: string; expiresAt: string };
    }>(`/v1/cohorts/${cohortId}/trainees`, {
      method: 'POST',
      authMode: 'trainer',
      body: JSON.stringify(input),
    }),

  getLiveRoster: (id: string) =>
    apiRequest<LiveSnapshotResponse>(`/v1/sessions/${id}/live`, { authMode: 'trainer' }),
};
