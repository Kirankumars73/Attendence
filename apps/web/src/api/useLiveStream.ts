import { useEffect, useState } from 'react';
import { apiFetch, getStoredAuth } from './client';

export interface LiveRosterEntry {
  traineeId: string;
  externalId: string;
  fullName: string;
  liveState:
    | 'detected'
    | 'recently_seen'
    | 'not_detected'
    | 'bt_off'
    | 'no_device'
    | 'silent_device'
    | 'beacon_silent';
  lastSeenAt: string | null;
  lastRssi: number | null;
  relayCodeVerified: boolean;
}

export interface LiveSnapshot {
  sessionId: string;
  title: string;
  state: string;
  beaconSilent: boolean;
  beaconLastHeartbeatAt: string | null;
  beaconDeviceLabel: string | null;
  requireRelayCode: boolean;
  currentRelayCode: { code: string; slot: number } | null;
  serverTimeMs: number;
  counts: {
    total: number;
    detected: number;
    recentlySeen: number;
    notDetected: number;
    btOff: number;
    noDevice: number;
  };
  roster: LiveRosterEntry[];
}

/**
 * Connects to GET /v1/sessions/:id/live/stream via fetch-based SSE (supports Authorization header
 * and Last-Event-ID resume per G8/E7) with automatic polling fallback.
 */
export function useLiveSession(sessionId: string | undefined): {
  snapshot: LiveSnapshot | null;
  connected: boolean;
  error: string | null;
  refresh: () => Promise<void>;
} {
  const [snapshot, setSnapshot] = useState<LiveSnapshot | null>(null);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = async (): Promise<void> => {
    if (!sessionId) return;
    try {
      const data = await apiFetch<LiveSnapshot>(`/v1/sessions/${sessionId}/live`);
      setSnapshot(data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load live roster');
    }
  };

  useEffect(() => {
    if (!sessionId) return;
    let active = true;
    let lastEventId = '';
    const abort = new AbortController();

    const loadSnapshot = async () => {
      try {
        const data = await apiFetch<LiveSnapshot>(`/v1/sessions/${sessionId}/live`);
        if (active) {
          setSnapshot(data);
          setError(null);
        }
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : 'Unable to refresh live view');
      }
    };

    const pollTimer = window.setInterval(() => {
      void loadSnapshot();
    }, 10_000);

    const connectStream = async () => {
      const auth = getStoredAuth();
      if (!auth) return;
      try {
        const res = await fetch(`/v1/sessions/${sessionId}/live/stream`, {
          headers: {
            Authorization: `Bearer ${auth.accessToken}`,
            ...(lastEventId ? { 'Last-Event-ID': lastEventId } : {}),
          },
          signal: abort.signal,
        });
        if (!res.ok || !res.body) {
          throw new Error('SSE unavailable');
        }
        if (active) setConnected(true);
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        for (;;) {
          const { done, value } = await reader.read();
          if (done || !active) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split('\n\n');
          buffer = frames.pop() ?? '';
          for (const frame of frames) {
            if (!frame || frame.startsWith(':')) continue;
            const lines = frame.split('\n');
            let eventType = 'message';
            let dataStr = '';
            for (const line of lines) {
              if (line.startsWith('id:')) lastEventId = line.slice(3).trim();
              else if (line.startsWith('event:')) eventType = line.slice(6).trim();
              else if (line.startsWith('data:')) dataStr += line.slice(5).trim();
            }
            if (eventType === 'snapshot' && dataStr) {
              setSnapshot(JSON.parse(dataStr) as LiveSnapshot);
            } else if (dataStr) {
              void loadSnapshot();
            }
          }
        }
      } catch {
        if (active) setConnected(false);
      }
    };

    void loadSnapshot();
    void connectStream();

    return () => {
      active = false;
      abort.abort();
      window.clearInterval(pollTimer);
    };
  }, [sessionId]);

  return { snapshot, connected, error, refresh };
}
