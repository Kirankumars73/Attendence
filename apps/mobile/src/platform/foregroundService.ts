import { NativeModules, Platform } from 'react-native';

export type ForegroundServiceMode = 'trainee_scan' | 'trainer_beacon';

interface NativeForegroundBridge {
  startService(mode: ForegroundServiceMode, title: string, body: string): Promise<void>;
  stopService(): Promise<void>;
}

function getBridge(): NativeForegroundBridge | null {
  const mods = NativeModules as { PresenceForegroundService?: NativeForegroundBridge };
  return mods.PresenceForegroundService ?? null;
}

/**
 * Starts/stops the Android `connectedDevice` foreground service (C3, B5, Section 12).
 * Uses a persistent notification so OEM task killers do not kill scanning or beacon hosting.
 */
export async function startForegroundService(mode: ForegroundServiceMode): Promise<void> {
  if (Platform.OS !== 'android') return;
  const bridge = getBridge();
  if (!bridge) return;
  if (mode === 'trainer_beacon') {
    await bridge.startService(mode, 'Beacon live', 'Broadcasting Presence session token');
  } else {
    await bridge.startService(
      mode,
      'Attendance tracking active',
      'Listening for your trainer beacon during this session',
    );
  }
}

export async function stopForegroundService(): Promise<void> {
  if (Platform.OS !== 'android') return;
  const bridge = getBridge();
  if (!bridge) return;
  await bridge.stopService();
}
