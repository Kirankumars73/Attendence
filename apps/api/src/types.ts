import type { PrismaClient } from '@prisma/client';
import type { Logger } from 'pino';
import type { AppEnv } from './config/env.js';
import type { Clock } from './lib/clock.js';
import type { MasterKeyRing } from './lib/masterKey.js';
import type { LiveEventBus } from './modules/live/eventBus.js';

export interface AppContext {
  env: AppEnv;
  db: PrismaClient;
  logger: Logger;
  clock: Clock;
  keys: MasterKeyRing;
  liveBus: LiveEventBus;
}

export interface AuthenticatedUser {
  id: string;
  role: 'admin' | 'trainer';
  email: string;
  name: string;
}

export interface AuthenticatedDevice {
  id: string;
  traineeId: string;
  cohortId: string;
  platform: 'ios' | 'android';
  osVersion: string;
  apiLevel: number | null;
  appVersion: string;
  preferredScanIntervalS: number | null;
  consentVersion: string | null;
  consentedAt: Date | null;
}

declare global {
  namespace Express {
    interface Request {
      requestId?: string;
      user?: AuthenticatedUser;
      device?: AuthenticatedDevice;
    }
  }
}
