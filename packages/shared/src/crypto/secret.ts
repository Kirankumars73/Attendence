import { hmac } from '@noble/hashes/hmac';
import { sha256 } from '@noble/hashes/sha256';
import { utf8ToBytes } from '@noble/hashes/utils';

/**
 * Constant-time byte array equality check.
 * Avoids early return on content mismatch; safe in both Node and React Native.
 */
export function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    const ba = a[i] ?? 0;
    const bb = b[i] ?? 0;
    diff |= ba ^ bb;
  }
  return diff === 0;
}

/**
 * Constant-time ASCII/UTF-8 string equality check.
 */
export function constantTimeEqualStrings(a: string, b: string): boolean {
  return constantTimeEqual(utf8ToBytes(a), utf8ToBytes(b));
}

/**
 * Derives a per-session 32-byte secret from the versioned master key.
 * sessionSecret = HMAC-SHA256(masterKey[keyVersion], 'presence/session/' + sessionId)
 */
export function deriveSessionSecret(masterKey: Uint8Array, sessionId: string): Uint8Array {
  if (masterKey.length !== 32) {
    throw new RangeError(`masterKey must be exactly 32 bytes, got ${masterKey.length}`);
  }
  if (sessionId.length === 0) {
    throw new RangeError('sessionId must not be empty');
  }
  const message = utf8ToBytes(`presence/session/${sessionId}`);
  return hmac(sha256, masterKey, message);
}
