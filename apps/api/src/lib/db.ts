import { PrismaClient } from '@prisma/client';

let singleton: PrismaClient | null = null;

export function getPrisma(databaseUrl?: string): PrismaClient {
  if (!singleton) {
    singleton = new PrismaClient(
      databaseUrl ? { datasources: { db: { url: databaseUrl } } } : undefined,
    );
  }
  return singleton;
}

export async function disconnectPrisma(): Promise<void> {
  if (singleton) {
    await singleton.$disconnect();
    singleton = null;
  }
}
