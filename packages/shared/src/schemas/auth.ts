import { z } from 'zod';
import { MIN_PASSWORD_LENGTH } from '../constants.js';

export const userRoleSchema = z.enum(['admin', 'trainer']);
export type UserRole = z.infer<typeof userRoleSchema>;

export const userStatusSchema = z.enum(['active', 'disabled']);
export type UserStatus = z.infer<typeof userStatusSchema>;

export const loginSchema = z
  .object({
    email: z.string().trim().email().max(254),
    password: z.string().min(1).max(256),
  })
  .strict();

export const refreshSchema = z
  .object({
    refreshToken: z.string().min(16).max(512),
  })
  .strict();

export const logoutSchema = z
  .object({
    refreshToken: z.string().min(16).max(512).optional(),
  })
  .strict();

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1).max(256),
    newPassword: z.string().min(MIN_PASSWORD_LENGTH).max(256),
  })
  .strict();

export const createTrainerSchema = z
  .object({
    email: z.string().trim().email().max(254),
    name: z.string().trim().min(1).max(120),
    password: z.string().min(MIN_PASSWORD_LENGTH).max(256),
  })
  .strict();

export const updateTrainerSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    email: z.string().trim().email().max(254).optional(),
  })
  .strict();

export const paginationQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(200).default(50),
    cursor: z.string().min(1).max(64).optional(),
  })
  .strict();
