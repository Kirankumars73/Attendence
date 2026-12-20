import type { Policy as PolicyRow, PrismaClient } from '@prisma/client';
import { DEFAULT_POLICY, type Policy } from '@presence/shared';
import { newId } from '../../lib/ids.js';

export function rowToPolicy(row: PolicyRow): Policy {
  return {
    scanIntervalS: row.scanIntervalS,
    allowCustomScanInterval: row.allowCustomScanInterval,
    minScanIntervalS: row.minScanIntervalS,
    maxScanIntervalS: row.maxScanIntervalS,
    gapToleranceS: row.gapToleranceS,
    presentThresholdPct: Number(row.presentThresholdPct),
    absentBelowPct: Number(row.absentBelowPct),
    lateGraceMin: row.lateGraceMin,
    earlyLeaveGraceMin: row.earlyLeaveGraceMin,
    countUnverified: row.countUnverified,
    minRssi: row.minRssi,
    autoDetectOutages: row.autoDetectOutages,
    outageThresholdS: row.outageThresholdS,
    finalizeGraceMin: row.finalizeGraceMin,
    maxUploadLagHours: row.maxUploadLagHours,
    scanWindowPaddingMin: row.scanWindowPaddingMin,
    requireRelayCode: row.requireRelayCode,
  };
}

export async function getEffectivePolicy(
  db: PrismaClient,
  cohortId: string | null,
): Promise<{ version: number; policy: Policy; source: 'cohort' | 'global' | 'builtin' }> {
  if (cohortId) {
    const cohortRow = await db.policy.findFirst({
      where: { cohortId },
      orderBy: { version: 'desc' },
    });
    if (cohortRow) {
      return { version: cohortRow.version, policy: rowToPolicy(cohortRow), source: 'cohort' };
    }
  }
  const globalRow = await db.policy.findFirst({
    where: { cohortId: null },
    orderBy: { version: 'desc' },
  });
  if (globalRow) {
    return { version: globalRow.version, policy: rowToPolicy(globalRow), source: 'global' };
  }
  return { version: 0, policy: { ...DEFAULT_POLICY }, source: 'builtin' };
}

export async function upsertPolicy(
  db: PrismaClient,
  cohortId: string | null,
  policy: Policy,
): Promise<{ id: string; version: number; policy: Policy }> {
  const latest = await db.policy.findFirst({
    where: { cohortId },
    orderBy: { version: 'desc' },
    select: { version: true },
  });
  const version = (latest?.version ?? 0) + 1;
  const created = await db.policy.create({
    data: {
      id: newId(),
      cohortId,
      version,
      scanIntervalS: policy.scanIntervalS,
      allowCustomScanInterval: policy.allowCustomScanInterval,
      minScanIntervalS: policy.minScanIntervalS,
      maxScanIntervalS: policy.maxScanIntervalS,
      gapToleranceS: policy.gapToleranceS,
      presentThresholdPct: policy.presentThresholdPct,
      absentBelowPct: policy.absentBelowPct,
      lateGraceMin: policy.lateGraceMin,
      earlyLeaveGraceMin: policy.earlyLeaveGraceMin,
      countUnverified: policy.countUnverified,
      minRssi: policy.minRssi,
      autoDetectOutages: policy.autoDetectOutages,
      outageThresholdS: policy.outageThresholdS,
      finalizeGraceMin: policy.finalizeGraceMin,
      maxUploadLagHours: policy.maxUploadLagHours,
      scanWindowPaddingMin: policy.scanWindowPaddingMin,
      requireRelayCode: policy.requireRelayCode,
    },
  });
  return { id: created.id, version: created.version, policy: rowToPolicy(created) };
}
