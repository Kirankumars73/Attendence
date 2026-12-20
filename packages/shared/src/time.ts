import { SLOT_MS } from './constants.js';

/**
 * Pure time-slot helpers. Never calls Date.now() so all logic is deterministic.
 */
export function slotFromMs(unixMs: number): number {
  if (!Number.isFinite(unixMs) || unixMs < 0) {
    throw new RangeError(`unixMs must be a non-negative finite number, got ${unixMs}`);
  }
  return Math.floor(unixMs / SLOT_MS);
}

export function slotStartMs(slot: number): number {
  if (!Number.isInteger(slot) || slot < 0 || slot > 0xffffffff) {
    throw new RangeError(`slot must be a uint32 integer, got ${slot}`);
  }
  return slot * SLOT_MS;
}

export function slotEndMs(slot: number): number {
  return slotStartMs(slot) + SLOT_MS;
}

export function uint32ToBytesBE(value: number): Uint8Array {
  if (!Number.isInteger(value) || value < 0 || value > 0xffffffff) {
    throw new RangeError(`value must fit in uint32, got ${value}`);
  }
  const out = new Uint8Array(4);
  out[0] = (value >>> 24) & 0xff;
  out[1] = (value >>> 16) & 0xff;
  out[2] = (value >>> 8) & 0xff;
  out[3] = value & 0xff;
  return out;
}

export function bytesToUint32BE(bytes: Uint8Array, offset = 0): number {
  const b0 = bytes[offset];
  const b1 = bytes[offset + 1];
  const b2 = bytes[offset + 2];
  const b3 = bytes[offset + 3];
  if (b0 === undefined || b1 === undefined || b2 === undefined || b3 === undefined) {
    throw new RangeError(`Cannot read uint32 at offset ${offset} from length ${bytes.length}`);
  }
  return ((b0 << 24) | (b1 << 16) | (b2 << 8) | b3) >>> 0;
}

/**
 * Formats a UTC Date in the given IANA timezone without relying on host locale.
 */
export function formatInTimeZone(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(date);
}
