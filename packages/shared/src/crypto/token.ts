import { hmac } from '@noble/hashes/hmac';
import { sha256 } from '@noble/hashes/sha256';
import { utf8ToBytes } from '@noble/hashes/utils';
import { BEACON_TOKEN_BYTES } from '../constants.js';
import { uint32ToBytesBE } from '../time.js';
import { constantTimeEqual } from './secret.js';

const TOKEN_DOMAIN = utf8ToBytes('tok');

/**
 * Computes the 8-byte truncated HMAC-SHA256 beacon token for a given slot.
 * token = first 8 bytes of HMAC-SHA256(sessionSecret, 'tok' || uint32_be(slot))
 */
export function computeBeaconToken(sessionSecret: Uint8Array, slot: number): Uint8Array {
  if (sessionSecret.length !== 32) {
    throw new RangeError(`sessionSecret must be 32 bytes, got ${sessionSecret.length}`);
  }
  const slotBytes = uint32ToBytesBE(slot);
  const input = new Uint8Array(TOKEN_DOMAIN.length + slotBytes.length);
  input.set(TOKEN_DOMAIN, 0);
  input.set(slotBytes, TOKEN_DOMAIN.length);
  const digest = hmac(sha256, sessionSecret, input);
  return digest.slice(0, BEACON_TOKEN_BYTES);
}

/**
 * Verifies a beacon token in constant time.
 */
export function verifyBeaconToken(
  sessionSecret: Uint8Array,
  slot: number,
  candidateToken: Uint8Array,
): boolean {
  if (candidateToken.length !== BEACON_TOKEN_BYTES) {
    return false;
  }
  const expected = computeBeaconToken(sessionSecret, slot);
  return constantTimeEqual(expected, candidateToken);
}
