import type { State as BlePlxState } from 'react-native-ble-plx';

export type BtAdapterState = 'on' | 'off' | 'unknown';

export interface BluetoothStateAdapter {
  onStateChange(
    listener: (state: BtAdapterState) => void,
    emitCurrent: boolean,
  ): { remove(): void };
  state(): Promise<BtAdapterState>;
}

export function mapBlePlxState(raw: BlePlxState | string): BtAdapterState {
  if (raw === 'PoweredOn') return 'on';
  if (raw === 'PoweredOff' || raw === 'Unauthorized') return 'off';
  return 'unknown';
}

export function subscribeBluetoothState(
  adapter: BluetoothStateAdapter,
  onChange: (state: BtAdapterState) => void,
): () => void {
  const sub = adapter.onStateChange(onChange, true);
  return () => {
    sub.remove();
  };
}

export async function requireBluetoothOn(adapter: BluetoothStateAdapter): Promise<void> {
  const current = await adapter.state();
  if (current !== 'on') {
    throw new Error('BLUETOOTH_OFF');
  }
}
