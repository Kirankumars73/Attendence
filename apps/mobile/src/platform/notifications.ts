import * as Notifications from 'expo-notifications';

export async function requestNotificationPermission(): Promise<boolean> {
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  const req = await Notifications.requestPermissionsAsync();
  return req.granted;
}

export async function notifyBluetoothOff(): Promise<void> {
  await Notifications.scheduleNotificationAsync({
    content: {
      title: 'Bluetooth is turned off',
      body: 'Turn on Bluetooth to be counted during your active session.',
    },
    trigger: null,
  });
}
