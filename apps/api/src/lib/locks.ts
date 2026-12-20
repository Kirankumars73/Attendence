import type { PrismaClient } from '@prisma/client';

/**
 * Runs a callback only if the MySQL advisory lock is acquired (E8).
 * Ensures scheduled jobs execute once across multiple API instances.
 */
export async function withAdvisoryLock<T>(
  db: PrismaClient,
  lockName: string,
  timeoutS: number,
  fn: () => Promise<T>,
): Promise<{ acquired: boolean; result?: T }> {
  const rows = await db.$queryRaw<Array<{ acquired: number | bigint | null }>>`
    SELECT GET_LOCK(${lockName}, ${timeoutS}) AS acquired
  `;
  const val = Number(rows[0]?.acquired ?? 0);
  if (val !== 1) {
    return { acquired: false };
  }
  try {
    const result = await fn();
    return { acquired: true, result };
  } finally {
    await db.$queryRaw`SELECT RELEASE_LOCK(${lockName})`;
  }
}
