import { hmac } from '@noble/hashes/hmac';
import { sha256 } from '@noble/hashes/sha256';
import { utf8ToBytes } from '@noble/hashes/utils';
import { RELAY_CODE_DIGITS } from '../constants.js';
import { uint32ToBytesBE } from '../time.js';
import { constantTimeEqualStrings } from './secret.js';

const OTP_DOMAIN = utf8ToBytes('otp');
const CODE_MODULO = 10 ** RELAY_CODE_DIGITS;

/**
 * Derives a rotating 6-digit on-screen verification code for relay-attack defense (B2).
 * Uses domain separation ('otp' || uint32_be(slot)) and RFC 4226 dynamic truncation.
 */
export function computeRelayCode(sessionSecret: Uint8Array, slot: number): string {
  if (sessionSecret.length !== 32) {
    throw new RangeError(`sessionSecret must be 32 bytes, got ${sessionSecret.length}`);
  }
  const slotBytes = uint32ToBytesBE(slot);
  const input = new Uint8Array(OTP_DOMAIN.length + slotBytes.length);
  input.set(OTP_DOMAIN, 0);
  input.set(slotBytes, OTP_DOMAIN.length);
  const digest = hmac(sha256, sessionSecret, input);

  const lastByte = digest[digest.length - 1] ?? 0;
  const offset = lastByte & 0x0f;
  const b0 = (digest[offset] ?? 0) & 0x7f;
  const b1 = digest[offset + 1] ?? 0;
  const b2 = digest[offset + 2] ?? 0;
  const b3 = digest[offset + 3] ?? 0;
  const binary = (b0 << 24) | (b1 << 16) | (b2 << 8) | b3;
  const code = binary % CODE_MODULO;
  return code.toString(10).padStart(RELAY_CODE_DIGITS, '0');
}

/**
 * Verifies a relay verification code against a slot (or ±windowSlots tolerance).
 * Comparison is constant-time across all candidate slots.
 */
export function verifyRelayCode(
  sessionSecret: Uint8Array,
  slot: number,
  candidateCode: string,
  windowSlots = 1,
): { valid: boolean; matchedSlot: number | null } {
  const normalized = candidateCode.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(normalized)) {
    return { valid: false, matchedSlot: null };
  }

  let matchedSlot: number | null = null;
  for (let delta = -windowSlots; delta <= windowSlots; delta += 1) {
    const candidateSlot = slot + delta;
    if (candidateSlot < 0 || candidateSlot > 0xffffffff) {
      continue;
    }
    const expected = computeRelayCode(sessionSecret, candidateSlot);
    if (constantTimeEqualStrings(expected, normalized) && matchedSlot === null) {
      matchedSlot = candidateSlot;
    }
  }

  return { valid: matchedSlot !== null, matchedSlot };
}
