import { z } from 'zod';
import { MAX_SIGHTING_BATCH_SIZE, RELAY_CODE_DIGITS } from '../constants.js';

export const sightingSourceSchema = z.enum(['ble_token', 'ibeacon_region']);
export type SightingSource = z.infer<typeof sightingSourceSchema>;

export const sightingAppStateSchema = z.enum(['fg', 'bg', 'unknown']);
export type SightingAppState = z.infer<typeof sightingAppStateSchema>;

export const sightingItemSchema = z
  .object({
    sessionShortId: z
      .string()
      .regex(/^[0-9a-fA-F]{8}$/)
      .transform((s) => s.toLowerCase()),
    slot: z.number().int().min(0).max(0xffffffff),
    /** Base64 or hex-encoded 8-byte token (16 hex chars) when verified=true. */
    token: z
      .string()
      .regex(/^[0-9a-fA-F]{16}$/)
      .transform((s) => s.toLowerCase())
      .optional(),
    rssi: z.number().int().min(-130).max(20).nullable().optional(),
    verified: z.boolean(),
    source: sightingSourceSchema,
    appState: sightingAppStateSchema,
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.verified && !val.token) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'token is required when verified is true',
        path: ['token'],
      });
    }
  });

export type SightingItemInput = z.infer<typeof sightingItemSchema>;

export const ingestSightingBatchSchema = z
  .object({
    clientBatchId: z.string().uuid(),
    items: z.array(sightingItemSchema).min(1).max(MAX_SIGHTING_BATCH_SIZE),
  })
  .strict();

export type IngestSightingBatchInput = z.infer<typeof ingestSightingBatchSchema>;

export const sightingItemResultSchema = z
  .object({
    index: z.number().int().min(0),
    status: z.enum(['accepted', 'duplicate', 'rejected']),
    reason: z.string().optional(),
    transient: z.boolean().optional(),
  })
  .strict();

export type SightingItemResult = z.infer<typeof sightingItemResultSchema>;

/** On-screen rotating relay-code submission (v1, B2). */
export const verifyRelayCodeRequestSchema = z
  .object({
    sessionShortId: z
      .string()
      .regex(/^[0-9a-fA-F]{8}$/)
      .transform((s) => s.toLowerCase()),
    code: z
      .string()
      .trim()
      .regex(new RegExp(`^\\d{${RELAY_CODE_DIGITS}}$`)),
  })
  .strict();
