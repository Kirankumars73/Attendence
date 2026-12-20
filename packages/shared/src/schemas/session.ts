import { z } from 'zod';

export const sessionStateSchema = z.enum([
  'scheduled',
  'live',
  'paused',
  'ended',
  'finalized',
  'cancelled',
]);
export type SessionState = z.infer<typeof sessionStateSchema>;

export const outageSourceSchema = z.enum(['heartbeat', 'auto', 'manual']);

export const createSessionSchema = z
  .object({
    cohortId: z.string().length(26),
    title: z.string().trim().min(1).max(160),
    scheduledStart: z.string().datetime({ offset: true }),
    scheduledEnd: z.string().datetime({ offset: true }),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (Date.parse(val.scheduledEnd) <= Date.parse(val.scheduledStart)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'scheduledEnd must be after scheduledStart',
        path: ['scheduledEnd'],
      });
    }
  });

export const updateSessionSchema = z
  .object({
    title: z.string().trim().min(1).max(160).optional(),
    scheduledStart: z.string().datetime({ offset: true }).optional(),
    scheduledEnd: z.string().datetime({ offset: true }).optional(),
  })
  .strict();

export const startSessionSchema = z
  .object({
    confirmed: z.literal(true),
    beaconDeviceLabel: z.string().trim().min(1).max(80).optional(),
    platform: z.enum(['android', 'ios']).optional(),
  })
  .strict();

export const beaconTakeoverSchema = z
  .object({
    beaconDeviceLabel: z.string().trim().min(1).max(80).optional(),
    platform: z.enum(['android', 'ios']).optional(),
  })
  .strict();

export const addBreakSchema = z
  .object({
    startsAt: z.string().datetime({ offset: true }),
    endsAt: z.string().datetime({ offset: true }),
    label: z.string().trim().min(1).max(120),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (Date.parse(val.endsAt) <= Date.parse(val.startsAt)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'endsAt must be after startsAt',
        path: ['endsAt'],
      });
    }
  });

export const addManualOutageSchema = z
  .object({
    startsAt: z.string().datetime({ offset: true }),
    endsAt: z.string().datetime({ offset: true }),
    note: z.string().trim().min(1).max(240).optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (Date.parse(val.endsAt) <= Date.parse(val.startsAt)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'endsAt must be after startsAt',
        path: ['endsAt'],
      });
    }
  });
