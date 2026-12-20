import { z } from 'zod';

const masterKeysSchema = z
  .string()
  .min(1)
  .transform((raw, ctx) => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'MASTER_KEYS must be valid JSON mapping version string -> base64 32-byte key',
      });
      return z.NEVER;
    }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'MASTER_KEYS must be a JSON object' });
      return z.NEVER;
    }
    const out = new Map<number, Uint8Array>();
    for (const [k, v] of Object.entries(parsed)) {
      const version = Number(k);
      if (!Number.isInteger(version) || version < 1) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `MASTER_KEYS version "${k}" must be a positive integer`,
        });
        return z.NEVER;
      }
      if (typeof v !== 'string') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `MASTER_KEYS["${k}"] must be a base64 string`,
        });
        return z.NEVER;
      }
      const bytes = new Uint8Array(Buffer.from(v, 'base64'));
      if (bytes.length !== 32) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `MASTER_KEYS["${k}"] must decode to exactly 32 bytes (got ${bytes.length})`,
        });
        return z.NEVER;
      }
      out.set(version, bytes);
    }
    if (out.size === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'MASTER_KEYS must contain at least one key',
      });
      return z.NEVER;
    }
    return out;
  });

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    TRUST_PROXY: z.coerce.number().int().min(0).max(10).default(0),
    DATABASE_URL: z.string().min(1),
    JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
    ACCESS_TTL_MIN: z.coerce.number().int().min(1).max(120).default(15),
    REFRESH_TTL_DAYS: z.coerce.number().int().min(1).max(365).default(30),
    MASTER_KEYS: masterKeysSchema,
    ACTIVE_MASTER_KEY_VERSION: z.coerce.number().int().min(1),
    DEVICE_TOKEN_PEPPER: z.string().min(32, 'DEVICE_TOKEN_PEPPER must be at least 32 characters'),
    CODE_PEPPER: z.string().min(32, 'CODE_PEPPER must be at least 32 characters'),
    CORS_ORIGINS: z
      .string()
      .default('http://localhost:5173')
      .transform((s) =>
        s
          .split(',')
          .map((x) => x.trim())
          .filter((x) => x.length > 0),
      ),
    MIN_APP_VERSION_ANDROID: z.string().default('0.1.0'),
    MIN_APP_VERSION_IOS: z.string().default('0.1.0'),
    RETENTION_SIGHTINGS_DAYS: z.coerce.number().int().min(1).max(3650).default(30),
    RETENTION_RECORDS_MONTHS: z.coerce.number().int().min(1).max(120).default(12),
    ENROLL_CODE_TTL_HOURS: z.coerce.number().int().min(1).max(720).default(72),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
    SSE_KEEPALIVE_S: z.coerce.number().int().min(5).max(120).default(20),
  })
  .superRefine((val, ctx) => {
    if (!val.MASTER_KEYS.has(val.ACTIVE_MASTER_KEY_VERSION)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `ACTIVE_MASTER_KEY_VERSION (${val.ACTIVE_MASTER_KEY_VERSION}) is not present in MASTER_KEYS`,
        path: ['ACTIVE_MASTER_KEY_VERSION'],
      });
    }
    if (val.NODE_ENV === 'production' && val.CORS_ORIGINS.includes('*')) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Wildcard CORS origin is not allowed in production',
        path: ['CORS_ORIGINS'],
      });
    }
  });

export type AppEnv = z.infer<typeof envSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): AppEnv {
  return envSchema.parse(source);
}
