import type { RequestHandler } from 'express';
import { ErrorCode } from '@presence/shared';
import type { AppEnv } from '../config/env.js';
import { AppError } from '../lib/problem.js';

export function compareSemver(a: string, b: string): number {
  const pa = a.split('.').map((n) => Number.parseInt(n, 10) || 0);
  const pb = b.split('.').map((n) => Number.parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i += 1) {
    const na = pa[i] ?? 0;
    const nb = pb[i] ?? 0;
    if (na < nb) return -1;
    if (na > nb) return 1;
  }
  return 0;
}

/**
 * Checks X-App-Version + X-Platform headers for mobile requests (C4).
 * Below the minimum version, responds 426 UPGRADE_REQUIRED.
 */
export function minAppVersion(env: AppEnv): RequestHandler {
  return (req, _res, next) => {
    const version = req.header('x-app-version');
    const platform = req.header('x-platform')?.toLowerCase();
    if (!version || !platform) {
      next();
      return;
    }
    const min =
      platform === 'ios'
        ? env.MIN_APP_VERSION_IOS
        : platform === 'android'
          ? env.MIN_APP_VERSION_ANDROID
          : null;
    if (min && compareSemver(version, min) < 0) {
      next(
        new AppError(
          ErrorCode.UPGRADE_REQUIRED,
          `App version ${version} is no longer supported. Please update to ${min} or newer.`,
          { minimumVersion: min, platform },
        ),
      );
      return;
    }
    next();
  };
}
