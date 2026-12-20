import { deriveSessionSecret } from '@presence/shared';
import type { AppEnv } from '../config/env.js';
import { AppError } from './problem.js';
import { ErrorCode } from '@presence/shared';

export interface MasterKeyRing {
  activeVersion: number;
  deriveSessionSecretBytes(keyVersion: number, sessionId: string): Uint8Array;
  deriveSessionSecretBase64(keyVersion: number, sessionId: string): string;
}

export function createMasterKeyRing(env: AppEnv): MasterKeyRing {
  const getKey = (version: number): Uint8Array => {
    const key = env.MASTER_KEYS.get(version);
    if (!key) {
      throw new AppError(
        ErrorCode.INTERNAL_ERROR,
        `Master key version ${version} is not configured`,
      );
    }
    return key;
  };

  return {
    activeVersion: env.ACTIVE_MASTER_KEY_VERSION,
    deriveSessionSecretBytes(keyVersion: number, sessionId: string): Uint8Array {
      return deriveSessionSecret(getKey(keyVersion), sessionId);
    },
    deriveSessionSecretBase64(keyVersion: number, sessionId: string): string {
      return Buffer.from(deriveSessionSecret(getKey(keyVersion), sessionId)).toString('base64');
    },
  };
}
