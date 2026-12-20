import { BleManager, ScanMode, type Device, type Subscription } from 'react-native-ble-plx';
import { mapBlePlxState, type BluetoothStateAdapter, type BtAdapterState } from './bluetoothState';

export interface ScannedAdvertisement {
  rssi: number | null;
  manufacturerDataBase64: string | null;
  serviceDataBase64: string | null;
  hasServiceUuid: boolean;
}

export interface BleScannerAdapter extends BluetoothStateAdapter {
  startFilteredScan(
    serviceUuid: string,
    onDevice: (adv: ScannedAdvertisement) => void,
    onError: (err: Error) => void,
  ): void;
  stopScan(): void;
  destroy(): void;
}

function readServiceDataBase64(device: Device, serviceUuid: string): string | null {
  const map = device.serviceData;
  if (!map) return null;
  const target = serviceUuid.toLowerCase();
  for (const [k, v] of Object.entries(map)) {
    if (k.toLowerCase() === target && typeof v === 'string') {
      return v;
    }
  }
  return null;
}

export function createBlePlxScanner(
  restoreStateIdentifier = 'com.presence.ble.restore',
): BleScannerAdapter {
  const manager = new BleManager({ restoreStateIdentifier });
  let btSub: Subscription | null = null;

  return {
    onStateChange(listener, emitCurrent) {
      btSub?.remove();
      btSub = manager.onStateChange((raw) => {
        listener(mapBlePlxState(raw));
      }, emitCurrent);
      return {
        remove: () => {
          btSub?.remove();
          btSub = null;
        },
      };
    },
    async state(): Promise<BtAdapterState> {
      const raw = await manager.state();
      return mapBlePlxState(raw);
    },
    startFilteredScan(serviceUuid, onDevice, onError) {
      void manager.startDeviceScan(
        [serviceUuid],
        {
          allowDuplicates: true,
          scanMode: ScanMode.LowPower,
        },
        (error, device) => {
          if (error) {
            onError(new Error(error.message));
            return;
          }
          if (!device) return;
          const uuids = (device.serviceUUIDs ?? []).map((u) => u.toLowerCase());
          onDevice({
            rssi: device.rssi ?? null,
            manufacturerDataBase64: device.manufacturerData ?? null,
            serviceDataBase64: readServiceDataBase64(device, serviceUuid),
            hasServiceUuid:
              uuids.includes(serviceUuid.toLowerCase()) || Boolean(device.manufacturerData),
          });
        },
      );
    },
    stopScan() {
      void manager.stopDeviceScan();
    },
    destroy() {
      btSub?.remove();
      void manager.stopDeviceScan();
      void manager.destroy();
    },
  };
}
