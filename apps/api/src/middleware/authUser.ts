import type { RequestHandler } from 'express';
import { jwtVerify } from 'jose';
import { ErrorCode, type UserRole } from '@presence/shared';
import type { AppContext } from '../types.js';
import { AppError } from '../lib/problem.js';

export function authUser(ctx: AppContext): RequestHandler {
  const secretBytes = new TextEncoder().encode(ctx.env.JWT_SECRET);

  return (req, _res, next) => {
    const header = req.header('authorization');
    if (!header || !header.startsWith('Bearer ')) {
      next(new AppError(ErrorCode.UNAUTHORIZED, 'Missing bearer access token'));
      return;
    }
    const token = header.slice('Bearer '.length).trim();
    if (!token) {
      next(new AppError(ErrorCode.UNAUTHORIZED, 'Empty bearer access token'));
      return;
    }

    jwtVerify(token, secretBytes, {
      algorithms: ['HS256'],
      currentDate: ctx.clock.now(),
    })
      .then(async ({ payload }) => {
        const sub = payload.sub;
        const role = payload.role;
        if (typeof sub !== 'string' || (role !== 'admin' && role !== 'trainer')) {
          throw new AppError(ErrorCode.UNAUTHORIZED, 'Invalid access token payload');
        }
        const user = await ctx.db.user.findUnique({
          where: { id: sub },
          select: { id: true, role: true, email: true, name: true, status: true },
        });
        if (!user || user.status !== 'active') {
          throw new AppError(ErrorCode.ACCOUNT_DISABLED, 'Account is disabled or unavailable');
        }
        req.user = { id: user.id, role: user.role, email: user.email, name: user.name };
        next();
      })
      .catch((err: unknown) => {
        if (err instanceof AppError) {
          next(err);
          return;
        }
        next(new AppError(ErrorCode.TOKEN_EXPIRED, 'Access token is invalid or expired'));
      });
  };
}

export function requireRole(...roles: UserRole[]): RequestHandler {
  return (req, _res, next) => {
    if (!req.user) {
      next(new AppError(ErrorCode.UNAUTHORIZED, 'Authentication required'));
      return;
    }
    if (!roles.includes(req.user.role)) {
      next(new AppError(ErrorCode.FORBIDDEN, 'Insufficient role permissions'));
      return;
    }
    next();
  };
}
