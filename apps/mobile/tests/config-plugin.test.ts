import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

interface ManifestShape {
  'uses-feature'?: Array<{ $: Record<string, string> }>;
  'uses-permission'?: Array<{ $: Record<string, string> }>;
  application?: Array<{ service?: Array<{ $: Record<string, string> }> }>;
}

interface ConfigPluginModule {
  renderKotlinSources: (packageName: string) => Record<string, string>;
  patchAndroidManifest: (manifest: ManifestShape, packageName: string) => unknown;
  patchMainApplication: (contents: string, language: 'kt' | 'java', packageName: string) => string;
}

const require = createRequire(import.meta.url);
const plugin = require('../plugins/withPresenceBleBeacon.cjs') as ConfigPluginModule;

describe('withPresenceBleBeacon Expo config plugin', () => {
  it('generates Kotlin native BLE advertiser, foreground service, and package files', () => {
    const sources = plugin.renderKotlinSources('com.presence.attendance');
    expect(Object.keys(sources).sort()).toEqual([
      'PresenceBleAdvertiserModule.kt',
      'PresenceBleForegroundService.kt',
      'PresenceBlePackage.kt',
      'PresenceForegroundServiceModule.kt',
    ]);

    const adv = sources['PresenceBleAdvertiserModule.kt'] ?? '';
    expect(adv).toContain('override fun getName(): String = "PresenceBleAdvertiser"');
    expect(adv).toContain('fun isAdvertisingSupported(promise: Promise)');
    expect(adv).toContain('fun startAdvertising(');
    expect(adv).toContain('fun updatePayload(');
    expect(adv).toContain('fun stopAdvertising(promise: Promise)');
    expect(adv).toContain('.setConnectable(false)');
    expect(adv).toContain('addManufacturerData(companyId, payloadBytes)');

    const svc = sources['PresenceBleForegroundService.kt'] ?? '';
    expect(svc).toContain('ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE');
    expect(svc).toContain('NotificationManager.IMPORTANCE_LOW');

    const svcMod = sources['PresenceForegroundServiceModule.kt'] ?? '';
    expect(svcMod).toContain('override fun getName(): String = "PresenceForegroundService"');
    expect(svcMod).toContain('ContextCompat.startForegroundService');

    const pkg = sources['PresenceBlePackage.kt'] ?? '';
    expect(pkg).toContain('PresenceBleAdvertiserModule(reactContext)');
    expect(pkg).toContain('PresenceForegroundServiceModule(reactContext)');
  });

  it('patches AndroidManifest.xml with BLE hardware feature, legacy maxSdkVersion=30, and connectedDevice service', () => {
    const manifest: ManifestShape = {
      'uses-permission': [
        { $: { 'android:name': 'android.permission.BLUETOOTH' } },
        { $: { 'android:name': 'android.permission.BLUETOOTH_ADMIN' } },
        { $: { 'android:name': 'android.permission.ACCESS_FINE_LOCATION' } },
        { $: { 'android:name': 'android.permission.BLUETOOTH_SCAN' } },
      ],
      application: [{}],
    };

    plugin.patchAndroidManifest(manifest, 'com.presence.attendance');
    plugin.patchAndroidManifest(manifest, 'com.presence.attendance');

    expect(manifest['uses-feature']).toEqual([
      { $: { 'android:name': 'android.hardware.bluetooth_le', 'android:required': 'true' } },
    ]);
    expect(manifest['uses-permission']?.[0]?.$['android:maxSdkVersion']).toBe('30');
    expect(manifest['uses-permission']?.[1]?.$['android:maxSdkVersion']).toBe('30');
    expect(manifest['uses-permission']?.[2]?.$['android:maxSdkVersion']).toBe('30');
    expect(manifest['uses-permission']?.[3]?.$['android:maxSdkVersion']).toBeUndefined();
    expect(manifest.application?.[0]?.service).toEqual([
      {
        $: {
          'android:name': 'com.presence.attendance.PresenceBleForegroundService',
          'android:exported': 'false',
          'android:foregroundServiceType': 'connectedDevice',
        },
      },
    ]);
  });

  it('registers PresenceBlePackage idempotently in Kotlin MainApplication', () => {
    const sampleKt = `package com.presence.attendance

import android.app.Application
import com.facebook.react.PackageList

class MainApplication : Application() {
  override val reactNativeHost = object {
    fun getPackages() = PackageList(this).packages.apply {
      // Packages that cannot be autolinked yet can be added manually here
    }
  }
}
`;
    const once = plugin.patchMainApplication(sampleKt, 'kt', 'com.presence.attendance');
    expect(once).toContain('import com.presence.attendance.PresenceBlePackage');
    expect(once).toContain('add(PresenceBlePackage())');

    const twice = plugin.patchMainApplication(once, 'kt', 'com.presence.attendance');
    expect(twice).toBe(once);
  });
});
