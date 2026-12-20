# Phase 0: Real-Device BLE Spike Report

**Status:** PENDING REAL HARDWARE

This build environment does not have physical Android/iOS phones, Java/Gradle, or Android SDK installed. Phase 1 (`packages/shared`, `apps/api`, DB schema, docs) has been scaffolded first so backend and protocol verification proceed cleanly.

## Measurements Required Before Shipping Mobile

1. **Android background advertising (Android 10, 12, 13, 14, 15, 16):** Rotate 17-byte payload every 30 s under a `connectedDevice` foreground service with screen off for 2 hours. Evaluate `react-native-ble-advertiser` vs. custom Kotlin `BluetoothLeAdvertiser` Expo module.
2. **Android & iOS scanning:** Foreground, background, and screen-locked discovery cadence. Confirm whether changing manufacturer data triggers new discoveries on iOS.
3. **Android scan throttling:** Verify `ScanScheduler` stays within the 5-starts-per-30s limit across Android 10–16.
4. **Aggressive-battery OEMs:** Test at least two of Xiaomi, Oppo, Vivo, Realme, and Samsung sleeping apps.
5. **RSSI spread:** Measure in a typical 20–50 person room vs. adjacent corridor.
6. **`neverForLocation` flag:** Verify custom service UUID advertisements are still delivered on Android 12–16 when `neverForLocation` is set.
7. **Payload placement:** Compare scan-response manufacturer data vs. service data across target phones.
