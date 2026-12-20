import { z } from 'zod';
import { MAX_ALLOWED_SCAN_INTERVAL_S, MIN_ALLOWED_SCAN_INTERVAL_S } from '../constants.js';

export const platformSchema = z.enum(['ios', 'android']);
export type Platform = z.infer<typeof platformSchema>;

export const deviceStatusSchema = z.enum(['active', 'revoked']);
export type DeviceStatus = z.infer<typeof deviceStatusSchema>;

export const enrollDeviceInfoSchema = z
  .object({
    platform: platformSchema,
    osVersion: z.string().trim().min(1).max(32),
    /** Optional Android API level / iOS major version for universal version-aware behavior. */
    apiLevel: z.number().int().min(1).max(100).optional(),
    appVersion: z.string().trim().min(1).max(32),
    modelLabel: z.string().trim().min(1).max(80).optional(),
  })
  .strict();

export const redeemEnrollmentCodeSchema = z
  .object({
    code: z
      .string()
      .trim()
      .min(8)
      .max(16)
      .transform((s) => s.replace(/[\s-]/g, '').toUpperCase()),
    device: enrollDeviceInfoSchema,
  })
  .strict();

export const issueEnrollmentCodeSchema = z
  .object({
    revokeExisting: z.boolean().default(false),
  })
  .strict();

export const consentSchema = z
  .object({
    version: z.string().trim().min(1).max(32),
  })
  .strict();

export const updateDevicePreferencesSchema = z
  .object({
    /** Trainee-selectable scan interval (seconds), clamped to cohort policy bounds. */
    preferredScanIntervalS: z
      .number()
      .int()
      .min(MIN_ALLOWED_SCAN_INTERVAL_S)
      .max(MAX_ALLOWED_SCAN_INTERVAL_S)
      .nullable(),
  })
  .strict();
