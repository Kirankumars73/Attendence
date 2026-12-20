import { ANDROID_API_LEVELS } from '@presence/shared';

export type PermissionStatus = 'granted' | 'denied' | 'partial' | 'unknown';

export interface PermissionCheckResult {
  status: PermissionStatus;
  missing: string[];
  needsSettingsRedirect: boolean;
}

export function requiredPermissionsForPlatform(
  platform: 'android' | 'ios',
  apiLevel: number,
  role: 'trainee' | 'trainer',
): string[] {
  if (platform === 'ios') {
    return ['ios.bluetooth'];
  }

  const perms: string[] = [];
  if (apiLevel >= ANDROID_API_LEVELS.S) {
    perms.push('android.permission.BLUETOOTH_SCAN');
    if (role === 'trainer') {
      perms.push('android.permission.BLUETOOTH_ADVERTISE');
    }
    perms.push('android.permission.BLUETOOTH_CONNECT');
  } else {
    perms.push('android.permission.ACCESS_FINE_LOCATION');
  }

  if (apiLevel >= ANDROID_API_LEVELS.TIRAMISU) {
    perms.push('android.permission.POST_NOTIFICATIONS');
  }

  return perms;
}
