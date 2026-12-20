import { z } from 'zod';

export const cohortStatusSchema = z.enum(['active', 'archived']);
export type CohortStatus = z.infer<typeof cohortStatusSchema>;

export const traineeStatusSchema = z.enum(['active', 'inactive']);
export type TraineeStatus = z.infer<typeof traineeStatusSchema>;

export const traineeSourceSchema = z.enum(['import', 'quick_add']);
export type TraineeSource = z.infer<typeof traineeSourceSchema>;

export const createCohortSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    timezone: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .refine(
        (tz) => {
          try {
            new Intl.DateTimeFormat('en-US', { timeZone: tz });
            return true;
          } catch {
            return false;
          }
        },
        { message: 'Invalid IANA timezone' },
      ),
  })
  .strict();

export const updateCohortSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    timezone: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .refine(
        (tz) => {
          try {
            new Intl.DateTimeFormat('en-US', { timeZone: tz });
            return true;
          } catch {
            return false;
          }
        },
        { message: 'Invalid IANA timezone' },
      )
      .optional(),
    status: cohortStatusSchema.optional(),
    ownerId: z.string().length(26).optional(),
  })
  .strict();

export const quickAddTraineeSchema = z
  .object({
    externalId: z.string().trim().min(1).max(64),
    fullName: z.string().trim().min(1).max(160),
    email: z.string().trim().email().max(254).nullable().optional(),
  })
  .strict();

export const updateTraineeSchema = z
  .object({
    fullName: z.string().trim().min(1).max(160).optional(),
    email: z.string().trim().email().max(254).nullable().optional(),
  })
  .strict();
