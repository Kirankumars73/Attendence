import { z } from 'zod';
import { MAX_ALLOWED_SCAN_INTERVAL_S, MIN_ALLOWED_SCAN_INTERVAL_S } from './constants.js';

export const policySchema = z
  .object({
    scanIntervalS: z
      .number()
      .int()
      .min(MIN_ALLOWED_SCAN_INTERVAL_S)
      .max(MAX_ALLOWED_SCAN_INTERVAL_S),
    allowCustomScanInterval: z.boolean(),
    minScanIntervalS: z
      .number()
      .int()
      .min(MIN_ALLOWED_SCAN_INTERVAL_S)
      .max(MAX_ALLOWED_SCAN_INTERVAL_S),
    maxScanIntervalS: z
      .number()
      .int()
      .min(MIN_ALLOWED_SCAN_INTERVAL_S)
      .max(MAX_ALLOWED_SCAN_INTERVAL_S),
    gapToleranceS: z.number().int().min(30).max(1800),
    presentThresholdPct: z.number().min(0).max(100),
    absentBelowPct: z.number().min(0).max(100),
    lateGraceMin: z.number().int().min(0).max(120),
    earlyLeaveGraceMin: z.number().int().min(0).max(120),
    countUnverified: z.boolean(),
    minRssi: z.number().int().min(-120).max(0).nullable(),
    autoDetectOutages: z.boolean(),
    outageThresholdS: z.number().int().min(60).max(1800),
    finalizeGraceMin: z.number().int().min(0).max(240),
    maxUploadLagHours: z.number().int().min(1).max(168),
    scanWindowPaddingMin: z.number().int().min(0).max(60),
    /**
     * When true, trainees must also submit the trainer's rotating on-screen 6-digit
     * relay-defense code during a session to avoid a relayUnverified flag (B2).
     */
    requireRelayCode: z.boolean(),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.absentBelowPct > val.presentThresholdPct) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'absentBelowPct must be less than or equal to presentThresholdPct',
        path: ['absentBelowPct'],
      });
    }
    if (val.minScanIntervalS > val.maxScanIntervalS) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'minScanIntervalS must be less than or equal to maxScanIntervalS',
        path: ['minScanIntervalS'],
      });
    }
    if (val.scanIntervalS < val.minScanIntervalS || val.scanIntervalS > val.maxScanIntervalS) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'scanIntervalS must lie between minScanIntervalS and maxScanIntervalS',
        path: ['scanIntervalS'],
      });
    }
  });

export type Policy = z.infer<typeof policySchema>;

export const DEFAULT_POLICY: Policy = {
  scanIntervalS: 60,
  allowCustomScanInterval: true,
  minScanIntervalS: 15,
  maxScanIntervalS: 180,
  gapToleranceS: 180,
  presentThresholdPct: 80,
  absentBelowPct: 25,
  lateGraceMin: 10,
  earlyLeaveGraceMin: 10,
  countUnverified: false,
  minRssi: null,
  autoDetectOutages: true,
  outageThresholdS: 180,
  finalizeGraceMin: 30,
  maxUploadLagHours: 48,
  scanWindowPaddingMin: 10,
  requireRelayCode: false,
};

export function validatePolicy(input: unknown): Policy {
  return policySchema.parse(input);
}

/**
 * Resolves the effective scan interval for a specific trainee device, honoring
 * policy bounds and clamping/validating user preference.
 */
export function resolveEffectiveScanIntervalS(
  policy: Policy,
  preferredScanIntervalS: number | null | undefined,
): number {
  if (!policy.allowCustomScanInterval || preferredScanIntervalS == null) {
    return policy.scanIntervalS;
  }
  const rounded = Math.round(preferredScanIntervalS);
  if (rounded < policy.minScanIntervalS) {
    return policy.minScanIntervalS;
  }
  if (rounded > policy.maxScanIntervalS) {
    return policy.maxScanIntervalS;
  }
  return rounded;
}
