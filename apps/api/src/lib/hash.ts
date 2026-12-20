import crypto from 'node:crypto';
import argon2 from 'argon2';
import { constantTimeEqualStrings } from '@presence/shared';

export async function hashPassword(plain: string): Promise<string> {
  return argon2.hash(plain, { type: argon2.argon2id });
}

export async function verifyPassword(hash: string, plain: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, plain);
  } catch {
    return false;
  }
}

export function pepperedSha256(value: string, pepper: string): string {
  return crypto.createHmac('sha256', pepper).update(value, 'utf8').digest('hex');
}

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function safeEqualHex(a: string, b: string): boolean {
  return constantTimeEqualStrings(a.toLowerCase(), b.toLowerCase());
}
