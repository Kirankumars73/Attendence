import type { RequestHandler } from 'express';
import { ErrorCode } from '@presence/shared';
import type { AppContext } from '../types.js';
import { pepperedSha256 } from '../lib/hash.js';
import { AppError } from '../lib/problem.js';

export function authDevice(ctx: AppContext): RequestHandler {
  return (req, _res, next) => {
    const header = req.header('authorization');
    if (!header || !header.startsWith('Device ')) {
      next(new AppError(ErrorCode.UNAUTHORIZED, 'Missing device credential'));
      return;
    }
    const rawToken = header.slice('Device '.length).trim();
    if (rawToken.length < 16) {
      next(new AppError(ErrorCode.UNAUTHORIZED, 'Invalid device credential'));
      return;
    }
    const tokenHash = pepperedSha256(rawToken, ctx.env.DEVICE_TOKEN_PEPPER);
    ctx.db.device
      .findUnique({
        where: { tokenHash },
        include: { trainee: { select: { id: true, cohortId: true, status: true } } },
      })
      .then((device) => {
        if (!device || device.status !== 'active') {
          throw new AppError(ErrorCode.DEVICE_REVOKED, 'Device credential is revoked or invalid');
        }
        if (device.trainee.status !== 'active') {
          throw new AppError(ErrorCode.TRAINEE_INACTIVE, 'Trainee is inactive');
        }
        req.device = {
          id: device.id,
          traineeId: device.traineeId,
          cohortId: device.trainee.cohortId,
          platform: device.platform,
          osVersion: device.osVersion,
          apiLevel: device.apiLevel,
          appVersion: device.appVersion,
          preferredScanIntervalS: device.preferredScanIntervalS,
          consentVersion: device.consentVersion,
          consentedAt: device.consentedAt,
        };
        next();
      })
      .catch((err: unknown) => {
        next(err);
      });
  };
}
