import { NativeModules, Platform } from 'react-native';
import { APP_SERVICE_UUID, COMPANY_ID } from '@presence/shared';

export class BeaconError extends Error {
  constructor(
    public readonly code:
      | 'BEACON_UNSUPPORTED'
      | 'BEACON_UNSUPPORTED_PLATFORM'
      | 'BEACON_START_FAILED'
      | 'BLUETOOTH_OFF',
    message: string,
  ) {
    super(message);
    this.name = 'BeaconError';
  }
}

export interface NativeBleAdvertiserBridge {
  isAdvertisingSupported(): Promise<boolean>;
  startAdvertising(serviceUuid: string, companyId: number, payloadBase64: string): Promise<void>;
  updatePayload(companyId: number, payloadBase64: string): Promise<void>;
  stopAdvertising(): Promise<void>;
}

export interface BeaconCapability {
  supported: boolean;
  reason?: 'BEACON_UNSUPPORTED_PLATFORM' | 'BEACON_UNSUPPORTED';
  message?: string;
}

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let bin = '';
  for (const b of bytes) {
    bin += String.fromCharCode(b);
  }
  return globalThis.btoa(bin);
}

function getNativeBridge(): NativeBleAdvertiserBridge | null {
  const mods = NativeModules as { PresenceBleAdvertiser?: NativeBleAdvertiserBridge };
  return mods.PresenceBleAdvertiser ?? null;
}

export interface BleAdvertiser {
  capabilityCheck(): Promise<BeaconCapability>;
  startAdvertising(payload: Uint8Array): Promise<void>;
  updatePayload(payload: Uint8Array): Promise<void>;
  stopAdvertising(): Promise<void>;
}

export function createNativeBleAdvertiser(): BleAdvertiser {
  return {
    async capabilityCheck(): Promise<BeaconCapability> {
      if (Platform.OS === 'ios') {
        return {
          supported: false,
          reason: 'BEACON_UNSUPPORTED_PLATFORM',
          message: 'iOS cannot host a BLE beacon in v1. Use an Android device as the beacon host.',
        };
      }
      const bridge = getNativeBridge();
      if (!bridge) {
        return {
          supported: false,
          reason: 'BEACON_UNSUPPORTED',
          message: 'BLE advertiser native module is not available in this build.',
        };
      }
      const ok = await bridge.isAdvertisingSupported();
      if (!ok) {
        return {
          supported: false,
          reason: 'BEACON_UNSUPPORTED',
          message: 'This Android device hardware does not support BLE peripheral advertising.',
        };
      }
      return { supported: true };
    },

    async startAdvertising(payload: Uint8Array): Promise<void> {
      const cap = await this.capabilityCheck();
      if (!cap.supported) {
        throw new BeaconError(
          cap.reason ?? 'BEACON_UNSUPPORTED',
          cap.message ?? 'Advertising unsupported',
        );
      }
      const bridge = getNativeBridge();
      if (!bridge) {
        throw new BeaconError('BEACON_UNSUPPORTED', 'Missing native advertiser bridge');
      }
      await bridge.startAdvertising(APP_SERVICE_UUID, COMPANY_ID, bytesToBase64(payload));
    },

    async updatePayload(payload: Uint8Array): Promise<void> {
      const bridge = getNativeBridge();
      if (!bridge) {
        throw new BeaconError('BEACON_UNSUPPORTED', 'Missing native advertiser bridge');
      }
      await bridge.updatePayload(COMPANY_ID, bytesToBase64(payload));
    },

    async stopAdvertising(): Promise<void> {
      const bridge = getNativeBridge();
      if (!bridge) return;
      await bridge.stopAdvertising();
    },
  };
}
