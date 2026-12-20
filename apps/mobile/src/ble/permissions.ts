import { Linking, PermissionsAndroid, Platform } from 'react-native';
import { ANDROID_API_LEVELS } from '@presence/shared';
import {
  requiredPermissionsForPlatform,
  type PermissionCheckResult,
  type PermissionStatus,
} from './permissionsCore';

export { requiredPermissionsForPlatform, type PermissionCheckResult, type PermissionStatus };

export async function checkBlePermissions(
  role: 'trainee' | 'trainer' = 'trainee',
): Promise<PermissionCheckResult> {
  if (Platform.OS !== 'android') {
    return { status: 'granted', missing: [], needsSettingsRedirect: false };
  }

  const apiLevel =
    typeof Platform.Version === 'number' ? Platform.Version : ANDROID_API_LEVELS.TIRAMISU;
  const required = requiredPermissionsForPlatform('android', apiLevel, role);
  const missing: string[] = [];

  for (const perm of required) {
    const granted = await PermissionsAndroid.check(
      perm as Parameters<typeof PermissionsAndroid.check>[0],
    );
    if (!granted) {
      missing.push(perm);
    }
  }

  if (missing.length === 0) {
    return { status: 'granted', missing: [], needsSettingsRedirect: false };
  }

  return {
    status: missing.length === required.length ? 'denied' : 'partial',
    missing,
    needsSettingsRedirect: false,
  };
}

export async function ensureBlePermissions(
  role: 'trainee' | 'trainer' = 'trainee',
): Promise<PermissionCheckResult> {
  if (Platform.OS !== 'android') {
    return { status: 'granted', missing: [], needsSettingsRedirect: false };
  }

  const apiLevel =
    typeof Platform.Version === 'number' ? Platform.Version : ANDROID_API_LEVELS.TIRAMISU;
  const required = requiredPermissionsForPlatform('android', apiLevel, role);
  const results = await PermissionsAndroid.requestMultiple(
    required as Parameters<typeof PermissionsAndroid.requestMultiple>[0],
  );

  const missing: string[] = [];
  let neverAskAgain = false;
  for (const perm of required) {
    const res = results[perm as keyof typeof results];
    if (res !== PermissionsAndroid.RESULTS.GRANTED) {
      missing.push(perm);
      if (res === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN) {
        neverAskAgain = true;
      }
    }
  }

  return {
    status:
      missing.length === 0 ? 'granted' : missing.length === required.length ? 'denied' : 'partial',
    missing,
    needsSettingsRedirect: neverAskAgain,
  };
}

export async function openSettingsDeepLink(): Promise<void> {
  await Linking.openSettings();
}
