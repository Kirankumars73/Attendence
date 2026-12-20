/**
 * Constant 128-bit BLE service UUID for Presence.
 * Generated once and shared across Android, iOS, API, and docs.
 */
export const APP_SERVICE_UUID = '677ff323-2f2f-488b-a68e-d98ac527af99';

/** Slot duration in milliseconds (30 seconds). */
export const SLOT_MS = 30_000;

/** Beacon payload format version. */
export const PAYLOAD_VERSION = 1;

/** Manufacturer company ID reserved for testing; revisit after Phase 0 spike. */
export const COMPANY_ID = 0xffff;

/** Exact byte length of the BLE beacon payload body. */
export const PAYLOAD_BYTE_LENGTH = 17;

/** Exact byte length of the truncated beacon HMAC token. */
export const BEACON_TOKEN_BYTES = 8;

/** Exact byte length of the session shortId. */
export const SHORT_ID_BYTES = 4;

/** Length of the on-screen rotating relay-defense verification code (v1, B2). */
export const RELAY_CODE_DIGITS = 6;

/** Length of Crockford base32 enrollment codes (40 bits entropy). */
export const ENROLLMENT_CODE_LENGTH = 8;

/** Maximum items accepted in a single sighting upload batch. */
export const MAX_SIGHTING_BATCH_SIZE = 200;

/** Maximum items buffered in the trainee SQLite sighting queue. */
export const MAX_QUEUE_SIZE = 5_000;

/** Window (minutes) after session end during which reopenSession is allowed. */
export const REOPEN_WINDOW_MIN = 15;

/** Hours after scheduled_end before closeStaleSessions auto-ends a session. */
export const STALE_SESSION_HOURS = 3;

/** Days of device inactivity before autoRevokeStaleDevices revokes it. */
export const STALE_DEVICE_DAYS = 90;

/** Maximum CSV upload size in bytes (2 MB). */
export const MAX_CSV_UPLOAD_BYTES = 2 * 1024 * 1024;

/** Maximum lookahead window (minutes) for GET /v1/device/active-sessions. */
export const ACTIVE_SESSION_LOOKAHEAD_MIN = 60;

/**
 * Current consent text version.
 * Bump whenever privacy/consent text changes so trainees are asked to re-consent.
 */
export const CONSENT_VERSION = '2026-12-v1';

/** Bounds for trainee-configurable scan intervals (seconds). */
export const MIN_ALLOWED_SCAN_INTERVAL_S = 15;
export const MAX_ALLOWED_SCAN_INTERVAL_S = 300;

/**
 * Android API levels used for universal version-aware behavior (Android 8–16+).
 * Mobile onboarding detects the real OS version and applies the matching rules.
 */
export const ANDROID_API_LEVELS = {
  MIN_SUPPORTED: 26, // Android 8.0
  Q: 29, // Android 10
  R: 30, // Android 11 (location permission required for BLE scan)
  S: 31, // Android 12 (BLUETOOTH_SCAN / BLUETOOTH_ADVERTISE / BLUETOOTH_CONNECT)
  TIRAMISU: 33, // Android 13 (POST_NOTIFICATIONS)
  UPSIDE_DOWN_CAKE: 34, // Android 14 (FOREGROUND_SERVICE_CONNECTED_DEVICE)
  VANILLA_ICE_CREAM: 35, // Android 15 (stricter background/FGS checks)
  BAKLAVA: 36, // Android 16 (latest release target)
} as const;

/** Crockford Base32 alphabet (excludes I, L, O, U to avoid ambiguity). */
export const CROCKFORD_BASE32_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** Minimum password length for trainers and admins. */
export const MIN_PASSWORD_LENGTH = 12;

/** Lockout policy constants. */
export const MAX_FAILED_LOGINS = 5;
export const LOCKOUT_DURATION_MIN = 15;
