import { z } from 'zod';

export const deviceEventTypeSchema = z.enum([
  'bt_off',
  'bt_on',
  'permission_revoked',
  'permission_granted',
  'battery_saver_on',
  'battery_saver_off',
  'app_foreground',
  'app_background',
  'scan_started',
  'scan_stopped',
]);
export type DeviceEventType = z.infer<typeof deviceEventTypeSchema>;

export const deviceEventInputSchema = z
  .object({
    type: deviceEventTypeSchema,
    sessionId: z.string().length(26).nullable().optional(),
    at: z.string().datetime({ offset: true }),
    meta: z.record(z.unknown()).optional(),
  })
  .strict();

export const deviceHeartbeatSchema = z
  .object({
    btState: z.enum(['on', 'off', 'unknown']),
    permissions: z.enum(['granted', 'denied', 'partial', 'unknown']),
    batterySaver: z.boolean(),
    appState: z.enum(['fg', 'bg', 'unknown']),
    events: z.array(deviceEventInputSchema).max(50).optional(),
  })
  .strict();

export const beaconHeartbeatSchema = z
  .object({
    advertising: z.boolean(),
    lastSlot: z.number().int().min(0).max(0xffffffff).nullable(),
    batteryPct: z.number().int().min(0).max(100).optional(),
    errors: z.array(z.string().max(160)).max(20).default([]),
    hostToken: z.string().min(8).max(128).optional(),
  })
  .strict();
