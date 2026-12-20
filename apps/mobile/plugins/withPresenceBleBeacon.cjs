/**
 * Expo config plugin for Presence BLE advertising & Android 14+ connectedDevice foreground service.
 * Ensures:
 *  - <uses-feature android:name="android.hardware.bluetooth_le" android:required="true" />
 *  - maxSdkVersion="30" on legacy BLUETOOTH / BLUETOOTH_ADMIN / ACCESS_FINE_LOCATION
 *  - foregroundServiceType="connectedDevice" service declaration
 *  - Kotlin native modules (PresenceBleAdvertiser, PresenceForegroundService) & package registration
 */
const fs = require('node:fs');
const path = require('node:path');
const {
  withAndroidManifest,
  withDangerousMod,
  withMainApplication,
} = require('@expo/config-plugins');

const SERVICE_CLASS = 'PresenceBleForegroundService';
const PACKAGE_CLASS = 'PresenceBlePackage';

function renderKotlinSources(packageName) {
  return {
    'PresenceBleAdvertiserModule.kt': `package ${packageName}

import android.Manifest
import android.bluetooth.BluetoothManager
import android.bluetooth.le.AdvertiseCallback
import android.bluetooth.le.AdvertiseData
import android.bluetooth.le.AdvertiseSettings
import android.bluetooth.le.BluetoothLeAdvertiser
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.os.ParcelUuid
import android.util.Base64
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.util.concurrent.atomic.AtomicBoolean

class PresenceBleAdvertiserModule(reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  private var activeCallback: AdvertiseCallback? = null
  private var activeServiceUuid: String? = null

  override fun getName(): String = "PresenceBleAdvertiser"

  private fun getAdvertiser(): Pair<BluetoothLeAdvertiser?, String?> {
    val ctx = reactApplicationContext
    if (!ctx.packageManager.hasSystemFeature(PackageManager.FEATURE_BLUETOOTH_LE)) {
      return Pair(null, "BEACON_UNSUPPORTED")
    }
    val btManager = ctx.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager
    val adapter = btManager?.adapter ?: return Pair(null, "BEACON_UNSUPPORTED")
    if (!adapter.isEnabled) {
      return Pair(null, "BLUETOOTH_OFF")
    }
    val advertiser = adapter.bluetoothLeAdvertiser
    if (advertiser == null || !adapter.isMultipleAdvertisementSupported) {
      return Pair(null, "BEACON_UNSUPPORTED")
    }
    return Pair(advertiser, null)
  }

  private fun hasAdvertisePermission(): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return true
    return ContextCompat.checkSelfPermission(
      reactApplicationContext,
      Manifest.permission.BLUETOOTH_ADVERTISE,
    ) == PackageManager.PERMISSION_GRANTED
  }

  private fun stopInternal() {
    val cb = activeCallback ?: return
    activeCallback = null
    val btManager =
      reactApplicationContext.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager
    val advertiser = btManager?.adapter?.bluetoothLeAdvertiser ?: return
    try {
      if (hasAdvertisePermission()) {
        advertiser.stopAdvertising(cb)
      }
    } catch (_: SecurityException) {
      // Permission revoked mid-session
    } catch (_: IllegalStateException) {
      // Adapter turned off mid-session
    }
  }

  private fun startInternal(
    serviceUuid: String,
    companyId: Int,
    payloadBase64: String,
    promise: Promise,
  ) {
    if (!hasAdvertisePermission()) {
      promise.reject("BEACON_START_FAILED", "BLUETOOTH_ADVERTISE permission not granted")
      return
    }
    val (advertiser, errorCode) = getAdvertiser()
    if (advertiser == null) {
      promise.reject(errorCode ?: "BEACON_UNSUPPORTED", "BLE peripheral advertising unavailable")
      return
    }

    val payloadBytes = try {
      Base64.decode(payloadBase64, Base64.DEFAULT)
    } catch (err: IllegalArgumentException) {
      promise.reject("BEACON_START_FAILED", "Invalid base64 beacon payload", err)
      return
    }

    stopInternal()
    activeServiceUuid = serviceUuid

    val settings = AdvertiseSettings.Builder()
      .setAdvertiseMode(AdvertiseSettings.ADVERTISE_MODE_LOW_LATENCY)
      .setTxPowerLevel(AdvertiseSettings.ADVERTISE_TX_POWER_MEDIUM)
      .setConnectable(false)
      .setTimeout(0)
      .build()

    val advertiseData = AdvertiseData.Builder()
      .setIncludeDeviceName(false)
      .setIncludeTxPowerLevel(false)
      .addServiceUuid(ParcelUuid.fromString(serviceUuid))
      .build()

    val scanResponse = AdvertiseData.Builder()
      .setIncludeDeviceName(false)
      .setIncludeTxPowerLevel(false)
      .addManufacturerData(companyId, payloadBytes)
      .build()

    val settled = AtomicBoolean(false)
    val callback = object : AdvertiseCallback() {
      override fun onStartSuccess(settingsInEffect: AdvertiseSettings) {
        if (settled.compareAndSet(false, true)) {
          promise.resolve(null)
        }
      }

      override fun onStartFailure(errorCodeInt: Int) {
        activeCallback = null
        if (settled.compareAndSet(false, true)) {
          promise.reject("BEACON_START_FAILED", "Advertise failed with code $errorCodeInt")
        }
      }
    }

    activeCallback = callback
    try {
      advertiser.startAdvertising(settings, advertiseData, scanResponse, callback)
    } catch (err: SecurityException) {
      activeCallback = null
      if (settled.compareAndSet(false, true)) {
        promise.reject("BEACON_START_FAILED", "SecurityException starting advertising", err)
      }
    } catch (err: Exception) {
      activeCallback = null
      if (settled.compareAndSet(false, true)) {
        promise.reject("BEACON_START_FAILED", "Failed to start BLE advertising", err)
      }
    }
  }

  @ReactMethod
  fun isAdvertisingSupported(promise: Promise) {
    val ctx = reactApplicationContext
    if (!ctx.packageManager.hasSystemFeature(PackageManager.FEATURE_BLUETOOTH_LE)) {
      promise.resolve(false)
      return
    }
    val btManager = ctx.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager
    val adapter = btManager?.adapter
    val supported = adapter != null &&
      (adapter.isMultipleAdvertisementSupported || adapter.bluetoothLeAdvertiser != null)
    promise.resolve(supported)
  }

  @ReactMethod
  fun startAdvertising(
    serviceUuid: String,
    companyId: Int,
    payloadBase64: String,
    promise: Promise,
  ) {
    startInternal(serviceUuid, companyId, payloadBase64, promise)
  }

  @ReactMethod
  fun updatePayload(companyId: Int, payloadBase64: String, promise: Promise) {
    val uuid = activeServiceUuid
    if (uuid == null) {
      promise.reject("BEACON_START_FAILED", "Advertising has not been started")
      return
    }
    startInternal(uuid, companyId, payloadBase64, promise)
  }

  @ReactMethod
  fun stopAdvertising(promise: Promise) {
    stopInternal()
    activeServiceUuid = null
    promise.resolve(null)
  }
}
`,

    [`${SERVICE_CLASS}.kt`]: `package ${packageName}

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder

class ${SERVICE_CLASS} : Service() {

  companion object {
    const val CHANNEL_ID = "presence_ble_foreground"
    const val NOTIFICATION_ID = 4102
    const val EXTRA_TITLE = "title"
    const val EXTRA_BODY = "body"
  }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val title = intent?.getStringExtra(EXTRA_TITLE) ?: "Presence active"
    val body = intent?.getStringExtra(EXTRA_BODY) ?: "BLE attendance service running"

    val manager = getSystemService(NotificationManager::class.java)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && manager != null) {
      val channel = NotificationChannel(
        CHANNEL_ID,
        "Presence BLE Service",
        NotificationManager.IMPORTANCE_LOW,
      ).apply {
        setShowBadge(false)
      }
      manager.createNotificationChannel(channel)
    }

    val iconRes = if (applicationInfo.icon != 0) {
      applicationInfo.icon
    } else {
      android.R.drawable.stat_sys_data_bluetooth
    }

    val notification = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      Notification.Builder(this, CHANNEL_ID)
    } else {
      @Suppress("DEPRECATION")
      Notification.Builder(this)
    }
      .setContentTitle(title)
      .setContentText(body)
      .setSmallIcon(iconRes)
      .setOngoing(true)
      .build()

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      startForeground(
        NOTIFICATION_ID,
        notification,
        ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE,
      )
    } else {
      startForeground(NOTIFICATION_ID, notification)
    }

    return START_STICKY
  }

  override fun onDestroy() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
      stopForeground(STOP_FOREGROUND_REMOVE)
    } else {
      @Suppress("DEPRECATION")
      stopForeground(true)
    }
    super.onDestroy()
  }
}
`,

    'PresenceForegroundServiceModule.kt': `package ${packageName}

import android.content.Intent
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

class PresenceForegroundServiceModule(reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  override fun getName(): String = "PresenceForegroundService"

  @ReactMethod
  fun startService(mode: String, title: String, body: String, promise: Promise) {
    val ctx = reactApplicationContext
    val intent = Intent(ctx, ${SERVICE_CLASS}::class.java).apply {
      putExtra("mode", mode)
      putExtra(${SERVICE_CLASS}.EXTRA_TITLE, title)
      putExtra(${SERVICE_CLASS}.EXTRA_BODY, body)
    }
    ContextCompat.startForegroundService(ctx, intent)
    promise.resolve(null)
  }

  @ReactMethod
  fun stopService(promise: Promise) {
    val ctx = reactApplicationContext
    ctx.stopService(Intent(ctx, ${SERVICE_CLASS}::class.java))
    promise.resolve(null)
  }
}
`,

    [`${PACKAGE_CLASS}.kt`]: `package ${packageName}

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ViewManager

class ${PACKAGE_CLASS} : ReactPackage {
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
    listOf(
      PresenceBleAdvertiserModule(reactContext),
      PresenceForegroundServiceModule(reactContext),
    )

  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> =
    emptyList()
}
`,
  };
}

function patchAndroidManifest(manifest, packageName) {
  if (!manifest['uses-feature']) {
    manifest['uses-feature'] = [];
  }
  const hasBleFeature = manifest['uses-feature'].some(
    (f) => f.$ && f.$['android:name'] === 'android.hardware.bluetooth_le',
  );
  if (!hasBleFeature) {
    manifest['uses-feature'].push({
      $: {
        'android:name': 'android.hardware.bluetooth_le',
        'android:required': 'true',
      },
    });
  }

  const legacyMax30 = new Set([
    'android.permission.BLUETOOTH',
    'android.permission.BLUETOOTH_ADMIN',
    'android.permission.ACCESS_FINE_LOCATION',
  ]);
  if (Array.isArray(manifest['uses-permission'])) {
    for (const perm of manifest['uses-permission']) {
      const name = perm.$?.['android:name'];
      if (name && legacyMax30.has(name)) {
        perm.$['android:maxSdkVersion'] = '30';
      }
    }
  }

  const app = manifest.application?.[0];
  if (app) {
    if (!app.service) app.service = [];
    const serviceName = `${packageName}.${SERVICE_CLASS}`;
    const exists = app.service.some((s) => s.$?.['android:name'] === serviceName);
    if (!exists) {
      app.service.push({
        $: {
          'android:name': serviceName,
          'android:exported': 'false',
          'android:foregroundServiceType': 'connectedDevice',
        },
      });
    }
  }

  return manifest;
}

function patchMainApplication(contents, language, packageName) {
  if (contents.includes(PACKAGE_CLASS)) {
    return contents;
  }

  const importLine =
    language === 'kt'
      ? `import ${packageName}.${PACKAGE_CLASS}`
      : `import ${packageName}.${PACKAGE_CLASS};`;

  let next = contents;
  if (!next.includes(importLine)) {
    next = next.replace(/(package\s+[^\r\n]+[\r\n]+)/, `$1${importLine}\n`);
  }

  if (language === 'kt') {
    if (next.includes('PackageList(this).packages.apply {')) {
      next = next.replace(
        'PackageList(this).packages.apply {',
        `PackageList(this).packages.apply {\n              add(${PACKAGE_CLASS}())`,
      );
    } else if (next.includes('val packages = PackageList(this).packages')) {
      next = next.replace(
        'val packages = PackageList(this).packages',
        `val packages = PackageList(this).packages\n      packages.add(${PACKAGE_CLASS}())`,
      );
    }
  } else {
    next = next.replace(
      'List<ReactPackage> packages = new PackageList(this).getPackages();',
      `List<ReactPackage> packages = new PackageList(this).getPackages();\n      packages.add(new ${PACKAGE_CLASS}());`,
    );
  }

  return next;
}

/** @param {import('@expo/config-plugins').ExportedConfig} config */
function withPresenceBleBeacon(config) {
  const packageName = config.android?.package || 'com.presence.attendance';

  config = withAndroidManifest(config, (mod) => {
    patchAndroidManifest(mod.modResults.manifest, packageName);
    return mod;
  });

  config = withMainApplication(config, (mod) => {
    mod.modResults.contents = patchMainApplication(
      mod.modResults.contents,
      mod.modResults.language,
      packageName,
    );
    return mod;
  });

  config = withDangerousMod(config, [
    'android',
    async (mod) => {
      const pkgPath = packageName.split('.');
      const targetDir = path.join(
        mod.modRequest.platformProjectRoot,
        'app',
        'src',
        'main',
        'java',
        ...pkgPath,
      );
      fs.mkdirSync(targetDir, { recursive: true });
      const sources = renderKotlinSources(packageName);
      for (const [filename, content] of Object.entries(sources)) {
        fs.writeFileSync(path.join(targetDir, filename), content, 'utf8');
      }
      return mod;
    },
  ]);

  return config;
}

withPresenceBleBeacon.renderKotlinSources = renderKotlinSources;
withPresenceBleBeacon.patchAndroidManifest = patchAndroidManifest;
withPresenceBleBeacon.patchMainApplication = patchMainApplication;

module.exports = withPresenceBleBeacon;
