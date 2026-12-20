import type { DeviceEventType } from '@presence/shared';

export interface DeviceEventPayload {
  type: DeviceEventType;
  sessionId?: string | null;
  at: string;
  meta?: Record<string, unknown>;
}

export interface DeviceHeartbeatPayload {
  btState: 'on' | 'off' | 'unknown';
  permissions: 'granted' | 'denied' | 'partial' | 'unknown';
  batterySaver: boolean;
  appState: 'fg' | 'bg' | 'unknown';
  events?: DeviceEventPayload[];
}

export interface BeaconHeartbeatPayload {
  advertising: boolean;
  lastSlot: number | null;
  batteryPct?: number;
  errors: string[];
  hostToken?: string;
}

export class HeartbeatBuffer {
  private events: DeviceEventPayload[] = [];

  pushEvent(ev: DeviceEventPayload): void {
    this.events.push(ev);
    if (this.events.length > 50) {
      this.events = this.events.slice(this.events.length - 50);
    }
  }

  async sendDeviceHeartbeat(
    state: Omit<DeviceHeartbeatPayload, 'events'>,
    sendFn: (payload: DeviceHeartbeatPayload) => Promise<unknown>,
  ): Promise<void> {
    const batch = this.events.slice(0, 50);
    const payload: DeviceHeartbeatPayload = {
      ...state,
      ...(batch.length > 0 ? { events: batch } : {}),
    };
    await sendFn(payload);
    this.events.splice(0, batch.length);
  }
}
