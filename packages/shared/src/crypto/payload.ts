import { bytesToHex, hexToBytes } from '@noble/hashes/utils';
import {
  BEACON_TOKEN_BYTES,
  PAYLOAD_BYTE_LENGTH,
  PAYLOAD_VERSION,
  SHORT_ID_BYTES,
} from '../constants.js';
import { bytesToUint32BE, uint32ToBytesBE } from '../time.js';

export interface DecodedBeaconPayload {
  version: number;
  shortId: string; // 8 lowercase hex chars
  slot: number; // uint32
  token: Uint8Array; // 8 bytes
}

export interface EncodeBeaconPayloadInput {
  version?: number;
  shortId: string;
  slot: number;
  token: Uint8Array;
}

const SHORT_ID_HEX_RE = /^[0-9a-fA-F]{8}$/;

/**
 * Encodes the 17-byte BLE beacon payload:
 *   byte 0:     payload version (1)
 *   bytes 1-4:  session shortId (4 bytes)
 *   bytes 5-8:  slot (uint32 big-endian)
 *   bytes 9-16: token (8 bytes)
 */
export function encodeBeaconPayload(input: EncodeBeaconPayloadInput): Uint8Array {
  const version = input.version ?? PAYLOAD_VERSION;
  if (!Number.isInteger(version) || version < 0 || version > 255) {
    throw new RangeError(`payload version must be uint8, got ${version}`);
  }
  if (!SHORT_ID_HEX_RE.test(input.shortId)) {
    throw new RangeError(`shortId must be 8 hex chars, got "${input.shortId}"`);
  }
  if (input.token.length !== BEACON_TOKEN_BYTES) {
    throw new RangeError(`token must be ${BEACON_TOKEN_BYTES} bytes, got ${input.token.length}`);
  }

  const out = new Uint8Array(PAYLOAD_BYTE_LENGTH);
  out[0] = version;
  out.set(hexToBytes(input.shortId.toLowerCase()), 1);
  out.set(uint32ToBytesBE(input.slot), 1 + SHORT_ID_BYTES);
  out.set(input.token, 1 + SHORT_ID_BYTES + 4);
  return out;
}

/**
 * Decodes and validates a raw 17-byte BLE beacon payload.
 * Returns null if length or payload version is invalid.
 */
export function decodeBeaconPayload(bytes: Uint8Array): DecodedBeaconPayload | null {
  if (bytes.length !== PAYLOAD_BYTE_LENGTH) {
    return null;
  }
  const version = bytes[0];
  if (version !== PAYLOAD_VERSION) {
    return null;
  }
  const shortIdBytes = bytes.slice(1, 1 + SHORT_ID_BYTES);
  const slot = bytesToUint32BE(bytes, 1 + SHORT_ID_BYTES);
  const token = bytes.slice(1 + SHORT_ID_BYTES + 4, PAYLOAD_BYTE_LENGTH);

  return {
    version,
    shortId: bytesToHex(shortIdBytes),
    slot,
    token,
  };
}
