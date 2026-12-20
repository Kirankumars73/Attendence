import type { Prisma, PrismaClient } from '@prisma/client';
import { newId } from '../../lib/ids.js';

export interface WriteAuditInput {
  actorType: 'user' | 'device' | 'system';
  actorId: string;
  action: string;
  entityType: string;
  entityId: string;
  meta?: Record<string, unknown>;
  ip?: string | undefined;
}

export async function writeAudit(
  db: PrismaClient | Prisma.TransactionClient,
  input: WriteAuditInput,
): Promise<void> {
  await db.auditLog.create({
    data: {
      id: newId(),
      actorType: input.actorType,
      actorId: input.actorId,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId,
      ...(input.meta !== undefined ? { meta: input.meta as Prisma.InputJsonValue } : {}),
      ...(input.ip !== undefined ? { ip: input.ip } : {}),
    },
  });
}
