import { Linking, Platform } from 'react-native';
import * as Device from 'expo-device';
import { selectBatteryHintGuide, type BatteryHintGuide } from './batteryHintsCore';

export type { BatteryHintGuide };

export function getBatteryHintGuide(manufacturerInput?: string | null): BatteryHintGuide {
  return selectBatteryHintGuide(manufacturerInput ?? Device.manufacturer);
}

export async function openBatterySettings(): Promise<void> {
  if (Platform.OS === 'android') {
    await Linking.openSettings();
  }
}
