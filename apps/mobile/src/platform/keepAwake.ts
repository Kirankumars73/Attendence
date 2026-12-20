import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';

const BEACON_KEEP_AWAKE_TAG = 'presence-trainer-beacon';

export async function enableBeaconKeepAwake(): Promise<void> {
  await activateKeepAwakeAsync(BEACON_KEEP_AWAKE_TAG);
}

export function disableBeaconKeepAwake(): void {
  void deactivateKeepAwake(BEACON_KEEP_AWAKE_TAG);
}
