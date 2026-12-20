import {
  COMPANY_ID,
  PAYLOAD_BYTE_LENGTH,
  decodeBeaconPayload,
  type SightingAppState,
} from '@presence/shared';

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export interface RawAdvertisementInput {
  manufacturerDataBase64?: string | null;
  serviceDataBase64?: string | null;
  rssi?: number | null;
  hasServiceUuid: boolean;
  appState: SightingAppState;
  fallbackSessionShortId?: string;
  fallbackSlot?: number;
}

export type ParsedSighting =
  | {
      kind: 'verified_payload';
      sessionShortId: string;
      slot: number;
      tokenHex: string;
      rssi: number | null;
      verified: true;
      source: 'ble_token';
      appState: SightingAppState;
    }
  | {
      kind: 'weak_signal';
      sessionShortId: string;
      slot: number;
      rssi: number | null;
      verified: false;
      source: 'ble_token';
      appState: SightingAppState;
    };

function decodeBase64(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }
  const bin = globalThis.atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function extractBodyBytes(bytes: Uint8Array): Uint8Array | null {
  if (bytes.length === PAYLOAD_BYTE_LENGTH) {
    return bytes;
  }
  // react-native-ble-plx prefixes manufacturerData with 2-byte little-endian company ID.
  if (bytes.length === PAYLOAD_BYTE_LENGTH + 2) {
    const lo = bytes[0] ?? 0;
    const hi = bytes[1] ?? 0;
    const companyId = lo | (hi << 8);
    if (companyId === COMPANY_ID) {
      return bytes.slice(2);
    }
  }
  return null;
}

/**
 * Parses a BLE advertisement into a verified 17-byte Presence payload or,
 * when iOS background discovery exposes only the service UUID without manufacturer data,
 * an unverified weak sighting (if a session fallback is active).
 */
export function parseAdvertisement(input: RawAdvertisementInput): ParsedSighting | null {
  const candidates = [input.manufacturerDataBase64, input.serviceDataBase64];
  for (const b64 of candidates) {
    if (!b64) continue;
    const raw = decodeBase64(b64);
    const body = extractBodyBytes(raw);
    if (!body) continue;
    const decoded = decodeBeaconPayload(body);
    if (!decoded) continue;
    return {
      kind: 'verified_payload',
      sessionShortId: decoded.shortId,
      slot: decoded.slot,
      tokenHex: bytesToHex(decoded.token),
      rssi: input.rssi ?? null,
      verified: true,
      source: 'ble_token',
      appState: input.appState,
    };
  }

  if (input.hasServiceUuid && input.fallbackSessionShortId && input.fallbackSlot !== undefined) {
    return {
      kind: 'weak_signal',
      sessionShortId: input.fallbackSessionShortId.toLowerCase(),
      slot: input.fallbackSlot,
      rssi: input.rssi ?? null,
      verified: false,
      source: 'ble_token',
      appState: input.appState,
    };
  }

  return null;
}
