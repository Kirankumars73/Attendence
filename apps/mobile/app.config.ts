import type { ExpoConfig } from 'expo/config';

const APP_VERSION = '1.0.0';

const config: ExpoConfig = {
  name: 'Presence',
  slug: 'presence',
  scheme: 'presence',
  version: APP_VERSION,
  orientation: 'portrait',
  userInterfaceStyle: 'automatic',
  newArchEnabled: false,
  plugins: [
    'expo-router',
    'expo-secure-store',
    'expo-sqlite',
    'expo-notifications',
    './plugins/withPresenceBleBeacon.cjs',
  ],
  android: {
    package: 'com.presence.attendance',
    versionCode: 1,
    permissions: [
      'android.permission.BLUETOOTH_SCAN',
      'android.permission.BLUETOOTH_ADVERTISE',
      'android.permission.BLUETOOTH_CONNECT',
      'android.permission.BLUETOOTH',
      'android.permission.BLUETOOTH_ADMIN',
      'android.permission.ACCESS_FINE_LOCATION',
      'android.permission.POST_NOTIFICATIONS',
      'android.permission.FOREGROUND_SERVICE',
      'android.permission.FOREGROUND_SERVICE_CONNECTED_DEVICE',
      'android.permission.WAKE_LOCK',
      'android.permission.INTERNET',
      'android.permission.ACCESS_NETWORK_STATE',
    ],
    blockedPermissions: ['android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS'],
  },
  ios: {
    bundleIdentifier: 'com.presence.attendance',
    buildNumber: '1',
    supportsTablet: false,
    infoPlist: {
      NSBluetoothAlwaysUsageDescription:
        'Presence uses Bluetooth Low Energy only during scheduled training sessions to detect your trainer beacon. No location or hardware addresses are stored.',
      UIBackgroundModes: ['bluetooth-central'],
    },
  },
  extra: {
    apiUrl:
      typeof process.env.EXPO_PUBLIC_API_URL === 'string'
        ? process.env.EXPO_PUBLIC_API_URL
        : 'http://10.0.2.2:4000',
    restoreStateIdentifier: 'com.presence.ble.restore',
  },
};

export default config;
