import { describe, expect, it } from 'vitest';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils';
import {
  PAYLOAD_BYTE_LENGTH,
  PAYLOAD_VERSION,
  SLOT_MS,
  computeBeaconToken,
  computeRelayCode,
  decodeBeaconPayload,
  deriveSessionSecret,
  encodeBeaconPayload,
  slotFromMs,
  slotStartMs,
  verifyBeaconToken,
  verifyRelayCode,
} from '../src/index.js';

// Fixed deterministic test vector master key (NOT a real secret — test fixture only)
const TEST_MASTER_KEY_HEX = '000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f';
const TEST_SESSION_ID = '01J00000000000000000000001';

describe('Beacon & relay token protocol', () => {
  it('[B7] maps timestamps to 30s slots deterministically', () => {
    expect(slotFromMs(0)).toBe(0);
    expect(slotFromMs(29_999)).toBe(0);
    expect(slotFromMs(30_000)).toBe(1);
    expect(slotFromMs(1_700_000_000_000)).toBe(Math.floor(1_700_000_000_000 / SLOT_MS));
    expect(slotStartMs(100)).toBe(100 * SLOT_MS);
  });

  it('[B1] derives session secret and verifies valid token while rejecting tampered/replayed slot', () => {
    const masterKey = hexToBytes(TEST_MASTER_KEY_HEX);
    const secret = deriveSessionSecret(masterKey, TEST_SESSION_ID);
    expect(secret).toHaveLength(32);

    const token = computeBeaconToken(secret, 56_666_666);
    expect(token).toHaveLength(8);
    expect(verifyBeaconToken(secret, 56_666_666, token)).toBe(true);
    // Different slot fails (replay prevention)
    expect(verifyBeaconToken(secret, 56_666_667, token)).toBe(false);
    // Flipped bit fails
    const bad = new Uint8Array(token);
    bad[0] = (bad[0] ?? 0) ^ 0x01;
    expect(verifyBeaconToken(secret, 56_666_666, bad)).toBe(false);
    // Wrong length fails
    expect(verifyBeaconToken(secret, 56_666_666, token.slice(0, 7))).toBe(false);
  });

  it('[B1] round-trips 17-byte beacon payload and rejects bad version or length', () => {
    const masterKey = hexToBytes(TEST_MASTER_KEY_HEX);
    const secret = deriveSessionSecret(masterKey, TEST_SESSION_ID);
    const slot = 56_666_700;
    const shortId = 'deadbeef';
    const token = computeBeaconToken(secret, slot);

    const encoded = encodeBeaconPayload({ shortId, slot, token });
    expect(encoded).toHaveLength(PAYLOAD_BYTE_LENGTH);
    expect(encoded[0]).toBe(PAYLOAD_VERSION);

    const decoded = decodeBeaconPayload(encoded);
    expect(decoded).not.toBeNull();
    expect(decoded?.version).toBe(PAYLOAD_VERSION);
    expect(decoded?.shortId).toBe(shortId);
    expect(decoded?.slot).toBe(slot);
    expect(bytesToHex(decoded?.token ?? new Uint8Array())).toBe(bytesToHex(token));

    // Bad version
    const badVer = new Uint8Array(encoded);
    badVer[0] = 2;
    expect(decodeBeaconPayload(badVer)).toBeNull();

    // Bad length
    expect(decodeBeaconPayload(encoded.slice(0, 16))).toBeNull();
  });

  it('[B2] computes and verifies rotating 6-digit relay code with ±1 slot tolerance', () => {
    const masterKey = hexToBytes(TEST_MASTER_KEY_HEX);
    const secret = deriveSessionSecret(masterKey, TEST_SESSION_ID);
    const slot = 56_666_800;

    const code = computeRelayCode(secret, slot);
    expect(code).toMatch(/^\d{6}$/);
    expect(verifyRelayCode(secret, slot, code, 1)).toEqual({ valid: true, matchedSlot: slot });
    expect(verifyRelayCode(secret, slot + 1, code, 1)).toEqual({ valid: true, matchedSlot: slot });
    expect(verifyRelayCode(secret, slot + 3, code, 1)).toEqual({ valid: false, matchedSlot: null });
    expect(verifyRelayCode(secret, slot, 'abcdef', 1)).toEqual({ valid: false, matchedSlot: null });
  });

  it('[G2] derives distinct secrets for different session IDs', () => {
    const masterKey = hexToBytes(TEST_MASTER_KEY_HEX);
    const s1 = deriveSessionSecret(masterKey, '01J00000000000000000000001');
    const s2 = deriveSessionSecret(masterKey, '01J00000000000000000000002');
    expect(bytesToHex(s1)).not.toBe(bytesToHex(s2));
  });
});
