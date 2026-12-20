import { z } from 'zod';

export const attendanceStatusSchema = z.enum(['present', 'partial', 'absent', 'excused']);

export const manualOverrideSchema = z
  .object({
    status: attendanceStatusSchema,
    reason: z.string().trim().min(3).max(500),
  })
  .strict();

export const recomputeSessionSchema = z
  .object({
    useCurrentCohortPolicy: z.boolean().default(false),
  })
  .strict();

export const cohortSummaryQuerySchema = z
  .object({
    from: z.string().datetime({ offset: true }).optional(),
    to: z.string().datetime({ offset: true }).optional(),
  })
  .strict();
