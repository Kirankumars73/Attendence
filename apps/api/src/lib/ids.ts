import { ulid } from 'ulid';
import crypto from 'node:crypto';
import { CROCKFORD_BASE32_ALPHABET, ENROLLMENT_CODE_LENGTH } from '@presence/shared';

export function newId(): string {
  return ulid();
}

export function randomShortIdHex(): string {
  return crypto.randomBytes(4).toString('hex');
}

export function randomOpaqueToken(byteLength = 32): string {
  return crypto.randomBytes(byteLength).toString('base64url');
}

/**
 * Generates an 8-character Crockford base32 enrollment code (40 bits entropy).
 */
export function generateEnrollmentCode(): string {
  const bytes = crypto.randomBytes(ENROLLMENT_CODE_LENGTH);
  let out = '';
  for (let i = 0; i < ENROLLMENT_CODE_LENGTH; i += 1) {
    const b = bytes[i] ?? 0;
    out += CROCKFORD_BASE32_ALPHABET[b & 31] ?? '0';
  }
  return out;
}
