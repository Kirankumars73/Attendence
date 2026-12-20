import { Router, type RequestHandler } from 'express';
import { SignJWT } from 'jose';
import {
  ErrorCode,
  LOCKOUT_DURATION_MIN,
  MAX_FAILED_LOGINS,
  changePasswordSchema,
  loginSchema,
  logoutSchema,
  refreshSchema,
} from '@presence/shared';
import type { AppContext } from '../../types.js';
import { hashPassword, sha256Hex, verifyPassword } from '../../lib/hash.js';
import { newId, randomOpaqueToken } from '../../lib/ids.js';
import { AppError } from '../../lib/problem.js';
import { authUser } from '../../middleware/authUser.js';
import { validateBody } from '../../middleware/validate.js';
import { noStore } from '../../middleware/noStore.js';
import { writeAudit } from '../audit/service.js';

export function createAuthRouter(ctx: AppContext, loginLimiter: RequestHandler): Router {
  const router = Router();
  const jwtSecretBytes = new TextEncoder().encode(ctx.env.JWT_SECRET);

  async function issueAccessToken(user: {
    id: string;
    role: 'admin' | 'trainer';
  }): Promise<string> {
    const nowSec = Math.floor(ctx.clock.nowMs() / 1000);
    return new SignJWT({ role: user.role })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(user.id)
      .setIssuedAt(nowSec)
      .setExpirationTime(nowSec + ctx.env.ACCESS_TTL_MIN * 60)
      .sign(jwtSecretBytes);
  }

  async function issueRefreshToken(
    userId: string,
    familyId: string,
    ip?: string,
    userAgent?: string,
  ): Promise<{ raw: string; id: string; expiresAt: Date }> {
    const id = newId();
    const raw = randomOpaqueToken(32);
    const tokenHash = sha256Hex(raw);
    const expiresAt = new Date(ctx.clock.nowMs() + ctx.env.REFRESH_TTL_DAYS * 24 * 60 * 60 * 1000);
    await ctx.db.refreshToken.create({
      data: {
        id,
        userId,
        familyId,
        tokenHash,
        expiresAt,
        ...(ip ? { ip } : {}),
        ...(userAgent ? { userAgent: userAgent.slice(0, 255) } : {}),
      },
    });
    return { raw, id, expiresAt };
  }

  router.post(
    '/auth/login',
    noStore,
    loginLimiter,
    validateBody(loginSchema),
    async (req, res, next) => {
      try {
        const body = req.body as { email: string; password: string };
        const email = body.email.toLowerCase();
        const user = await ctx.db.user.findUnique({ where: { email } });
        const now = ctx.clock.now();

        if (!user) {
          throw new AppError(ErrorCode.INVALID_CREDENTIALS, 'Invalid email or password');
        }
        if (user.status !== 'active') {
          throw new AppError(ErrorCode.ACCOUNT_DISABLED, 'Account is disabled');
        }
        if (user.lockedUntil && user.lockedUntil.getTime() > now.getTime()) {
          throw new AppError(
            ErrorCode.ACCOUNT_LOCKED,
            'Account is temporarily locked due to repeated failed sign-in attempts.',
            { lockedUntil: user.lockedUntil.toISOString() },
          );
        }

        const ok = await verifyPassword(user.passwordHash, body.password);
        if (!ok) {
          const nextFailed = user.failedLogins + 1;
          const lockedUntil =
            nextFailed >= MAX_FAILED_LOGINS
              ? new Date(now.getTime() + LOCKOUT_DURATION_MIN * 60 * 1000)
              : null;
          await ctx.db.user.update({
            where: { id: user.id },
            data: { failedLogins: nextFailed, lockedUntil },
          });
          await writeAudit(ctx.db, {
            actorType: 'user',
            actorId: user.id,
            action: lockedUntil ? 'auth.locked' : 'auth.login_failed',
            entityType: 'user',
            entityId: user.id,
            ip: req.ip,
          });
          if (lockedUntil) {
            throw new AppError(
              ErrorCode.ACCOUNT_LOCKED,
              `Too many failed attempts. Account locked for ${LOCKOUT_DURATION_MIN} minutes.`,
              { lockedUntil: lockedUntil.toISOString() },
            );
          }
          throw new AppError(ErrorCode.INVALID_CREDENTIALS, 'Invalid email or password');
        }

        await ctx.db.user.update({
          where: { id: user.id },
          data: { failedLogins: 0, lockedUntil: null, lastLoginAt: now },
        });

        const accessToken = await issueAccessToken(user);
        const refresh = await issueRefreshToken(user.id, newId(), req.ip, req.header('user-agent'));

        // Surface any sessions auto-closed as stale for this owner (F3)
        const staleClosedSessions = await ctx.db.session.findMany({
          where: { trainerId: user.id, autoClosedStale: true },
          select: { id: true, title: true, endedAt: true },
          take: 10,
          orderBy: { endedAt: 'desc' },
        });

        await writeAudit(ctx.db, {
          actorType: 'user',
          actorId: user.id,
          action: 'auth.login',
          entityType: 'user',
          entityId: user.id,
          ip: req.ip,
        });

        res.json({
          accessToken,
          refreshToken: refresh.raw,
          expiresIn: ctx.env.ACCESS_TTL_MIN * 60,
          user: { id: user.id, email: user.email, name: user.name, role: user.role },
          staleClosedSessions,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post('/auth/refresh', noStore, validateBody(refreshSchema), async (req, res, next) => {
    try {
      const body = req.body as { refreshToken: string };
      const tokenHash = sha256Hex(body.refreshToken);
      const existing = await ctx.db.refreshToken.findUnique({
        where: { tokenHash },
        include: { user: true },
      });
      const now = ctx.clock.now();

      if (!existing) {
        throw new AppError(ErrorCode.UNAUTHORIZED, 'Invalid refresh token');
      }

      // Reuse detection: already rotated/revoked token revokes the entire token family!
      if (existing.revokedAt !== null || existing.replacedById !== null) {
        await ctx.db.refreshToken.updateMany({
          where: { familyId: existing.familyId, revokedAt: null },
          data: { revokedAt: now },
        });
        await writeAudit(ctx.db, {
          actorType: 'user',
          actorId: existing.userId,
          action: 'auth.refresh_reuse_detected',
          entityType: 'user',
          entityId: existing.userId,
          meta: { familyId: existing.familyId },
          ip: req.ip,
        });
        throw new AppError(
          ErrorCode.TOKEN_REUSED,
          'Refresh token reuse detected. Please sign in again.',
        );
      }

      if (existing.expiresAt.getTime() <= now.getTime()) {
        throw new AppError(ErrorCode.TOKEN_EXPIRED, 'Refresh token expired');
      }
      if (existing.user.status !== 'active') {
        throw new AppError(ErrorCode.ACCOUNT_DISABLED, 'Account is disabled');
      }

      const nextRefresh = await issueRefreshToken(
        existing.userId,
        existing.familyId,
        req.ip,
        req.header('user-agent'),
      );
      await ctx.db.refreshToken.update({
        where: { id: existing.id },
        data: { revokedAt: now, replacedById: nextRefresh.id },
      });

      const accessToken = await issueAccessToken(existing.user);
      res.json({
        accessToken,
        refreshToken: nextRefresh.raw,
        expiresIn: ctx.env.ACCESS_TTL_MIN * 60,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/auth/logout',
    noStore,
    authUser(ctx),
    validateBody(logoutSchema),
    async (req, res, next) => {
      try {
        const body = req.body as { refreshToken?: string };
        const now = ctx.clock.now();
        if (body.refreshToken && req.user) {
          const tokenHash = sha256Hex(body.refreshToken);
          await ctx.db.refreshToken.updateMany({
            where: { tokenHash, userId: req.user.id },
            data: { revokedAt: now },
          });
        } else if (req.user) {
          await ctx.db.refreshToken.updateMany({
            where: { userId: req.user.id, revokedAt: null },
            data: { revokedAt: now },
          });
        }
        res.status(204).send();
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/auth/change-password',
    noStore,
    authUser(ctx),
    validateBody(changePasswordSchema),
    async (req, res, next) => {
      try {
        const userId = req.user?.id;
        if (!userId) throw new AppError(ErrorCode.UNAUTHORIZED, 'Authentication required');
        const body = req.body as { currentPassword: string; newPassword: string };
        const user = await ctx.db.user.findUnique({ where: { id: userId } });
        if (!user) throw new AppError(ErrorCode.NOT_FOUND, 'User not found');

        const ok = await verifyPassword(user.passwordHash, body.currentPassword);
        if (!ok) {
          throw new AppError(ErrorCode.INVALID_CREDENTIALS, 'Current password is incorrect');
        }
        const passwordHash = await hashPassword(body.newPassword);
        const now = ctx.clock.now();
        await ctx.db.$transaction([
          ctx.db.user.update({ where: { id: userId }, data: { passwordHash } }),
          ctx.db.refreshToken.updateMany({
            where: { userId, revokedAt: null },
            data: { revokedAt: now },
          }),
        ]);
        await writeAudit(ctx.db, {
          actorType: 'user',
          actorId: userId,
          action: 'auth.password_changed',
          entityType: 'user',
          entityId: userId,
          ip: req.ip,
        });
        res.status(204).send();
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
