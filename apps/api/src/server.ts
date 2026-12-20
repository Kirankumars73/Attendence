import fs from 'node:fs';
import path from 'node:path';
import { loadEnv } from './config/env.js';
import { createLogger } from './lib/logger.js';
import { getPrisma, disconnectPrisma } from './lib/db.js';
import { systemClock } from './lib/clock.js';
import { createMasterKeyRing } from './lib/masterKey.js';
import { LiveEventBus } from './modules/live/eventBus.js';
import { createApp } from './app.js';
import { startScheduler } from './jobs/scheduler.js';

function tryLoadLocalEnv(): void {
  const candidates = [
    path.resolve(process.cwd(), '.env'),
    path.resolve(process.cwd(), '../../.env'),
  ];
  for (const file of candidates) {
    if (fs.existsSync(file) && typeof process.loadEnvFile === 'function') {
      process.loadEnvFile(file);
      return;
    }
  }
}

function main(): void {
  tryLoadLocalEnv();
  const env = loadEnv();
  const logger = createLogger(env.LOG_LEVEL);
  const db = getPrisma(env.DATABASE_URL);
  const keys = createMasterKeyRing(env);
  const liveBus = new LiveEventBus();

  const ctx = { env, db, logger, clock: systemClock, keys, liveBus };
  const app = createApp(ctx);
  const jobs = startScheduler(ctx);

  const server = app.listen(env.PORT, () => {
    logger.info({ port: env.PORT, env: env.NODE_ENV }, 'Presence API listening');
  });

  const shutdown = (signal: string) => {
    logger.info({ signal }, 'Graceful shutdown started');
    for (const job of jobs) {
      job.stop();
    }
    server.close(() => {
      disconnectPrisma()
        .then(() => {
          logger.info('Graceful shutdown complete');
          process.exit(0);
        })
        .catch((err: unknown) => {
          logger.error({ err }, 'Error during DB disconnect');
          process.exit(1);
        });
    });
    setTimeout(() => {
      logger.warn('Forcing exit after shutdown timeout');
      process.exit(1);
    }, 10_000).unref();
  };

  process.on('SIGTERM', () => {
    shutdown('SIGTERM');
  });
  process.on('SIGINT', () => {
    shutdown('SIGINT');
  });
}

main();
