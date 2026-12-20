-- Presence Initial Schema Migration (MySQL 8.x, utf8mb4, UTC DATETIME(3))
-- Additional invariants enforced directly in MySQL:
--   1. At most one active device per trainee via generated column `active_flag`.
--   2. Unique `short_id` among live/paused sessions via generated column `live_short_id`.
--   3. Least-privilege production DB user should NOT have UPDATE or DELETE grants on `audit_log`.

CREATE TABLE `users` (
  `id` CHAR(26) NOT NULL,
  `email` VARCHAR(254) NOT NULL,
  `password_hash` VARCHAR(255) NOT NULL,
  `name` VARCHAR(120) NOT NULL,
  `role` ENUM('admin', 'trainer') NOT NULL,
  `status` ENUM('active', 'disabled') NOT NULL DEFAULT 'active',
  `failed_logins` INT NOT NULL DEFAULT 0,
  `locked_until` DATETIME(3) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `last_login_at` DATETIME(3) NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `users_email_key` (`email`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `refresh_tokens` (
  `id` CHAR(26) NOT NULL,
  `user_id` CHAR(26) NOT NULL,
  `family_id` CHAR(26) NOT NULL,
  `token_hash` CHAR(64) NOT NULL,
  `expires_at` DATETIME(3) NOT NULL,
  `revoked_at` DATETIME(3) NULL,
  `replaced_by_id` CHAR(26) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `ip` VARCHAR(64) NULL,
  `user_agent` VARCHAR(255) NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `refresh_tokens_token_hash_key` (`token_hash`),
  KEY `refresh_tokens_user_id_idx` (`user_id`),
  KEY `refresh_tokens_family_id_idx` (`family_id`),
  CONSTRAINT `refresh_tokens_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `cohorts` (
  `id` CHAR(26) NOT NULL,
  `name` VARCHAR(120) NOT NULL,
  `owner_id` CHAR(26) NOT NULL,
  `timezone` VARCHAR(64) NOT NULL,
  `status` ENUM('active', 'archived') NOT NULL DEFAULT 'active',
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `cohorts_owner_id_idx` (`owner_id`),
  KEY `cohorts_status_idx` (`status`),
  CONSTRAINT `cohorts_owner_id_fkey` FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `policies` (
  `id` CHAR(26) NOT NULL,
  `cohort_id` CHAR(26) NULL,
  `version` INT NOT NULL DEFAULT 1,
  `scan_interval_s` INT NOT NULL DEFAULT 60,
  `allow_custom_scan_interval` BOOLEAN NOT NULL DEFAULT true,
  `min_scan_interval_s` INT NOT NULL DEFAULT 15,
  `max_scan_interval_s` INT NOT NULL DEFAULT 180,
  `gap_tolerance_s` INT NOT NULL DEFAULT 180,
  `present_threshold_pct` DECIMAL(5,2) NOT NULL DEFAULT 80.00,
  `absent_below_pct` DECIMAL(5,2) NOT NULL DEFAULT 25.00,
  `late_grace_min` INT NOT NULL DEFAULT 10,
  `early_leave_grace_min` INT NOT NULL DEFAULT 10,
  `count_unverified` BOOLEAN NOT NULL DEFAULT false,
  `min_rssi` INT NULL,
  `auto_detect_outages` BOOLEAN NOT NULL DEFAULT true,
  `outage_threshold_s` INT NOT NULL DEFAULT 180,
  `finalize_grace_min` INT NOT NULL DEFAULT 30,
  `max_upload_lag_hours` INT NOT NULL DEFAULT 48,
  `scan_window_padding_min` INT NOT NULL DEFAULT 10,
  `require_relay_code` BOOLEAN NOT NULL DEFAULT false,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `policies_cohort_id_version_key` (`cohort_id`, `version`),
  KEY `policies_cohort_id_idx` (`cohort_id`),
  CONSTRAINT `policies_cohort_id_fkey` FOREIGN KEY (`cohort_id`) REFERENCES `cohorts`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `trainees` (
  `id` CHAR(26) NOT NULL,
  `cohort_id` CHAR(26) NOT NULL,
  `external_id` VARCHAR(64) NOT NULL,
  `full_name` VARCHAR(160) NOT NULL,
  `full_name_normalized` VARCHAR(160) NOT NULL,
  `email` VARCHAR(254) NULL,
  `status` ENUM('active', 'inactive') NOT NULL DEFAULT 'active',
  `source` ENUM('import', 'quick_add') NOT NULL DEFAULT 'import',
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `deactivated_at` DATETIME(3) NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `trainees_cohort_id_external_id_key` (`cohort_id`, `external_id`),
  KEY `trainees_cohort_id_status_idx` (`cohort_id`, `status`),
  KEY `trainees_cohort_id_full_name_normalized_idx` (`cohort_id`, `full_name_normalized`),
  CONSTRAINT `trainees_cohort_id_fkey` FOREIGN KEY (`cohort_id`) REFERENCES `cohorts`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `enrollment_codes` (
  `id` CHAR(26) NOT NULL,
  `trainee_id` CHAR(26) NOT NULL,
  `code_hash` CHAR(64) NOT NULL,
  `expires_at` DATETIME(3) NOT NULL,
  `redeemed_at` DATETIME(3) NULL,
  `redeemed_device_id` CHAR(26) NULL,
  `revoke_existing` BOOLEAN NOT NULL DEFAULT false,
  `created_by` CHAR(26) NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `enrollment_codes_code_hash_key` (`code_hash`),
  KEY `enrollment_codes_trainee_id_idx` (`trainee_id`),
  KEY `enrollment_codes_expires_at_idx` (`expires_at`),
  CONSTRAINT `enrollment_codes_trainee_id_fkey` FOREIGN KEY (`trainee_id`) REFERENCES `trainees`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `enrollment_codes_created_by_fkey` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `devices` (
  `id` CHAR(26) NOT NULL,
  `trainee_id` CHAR(26) NOT NULL,
  `token_hash` CHAR(64) NOT NULL,
  `platform` ENUM('ios', 'android') NOT NULL,
  `os_version` VARCHAR(32) NOT NULL,
  `api_level` INT NULL,
  `app_version` VARCHAR(32) NOT NULL,
  `model_label` VARCHAR(80) NULL,
  `preferred_scan_interval_s` INT NULL,
  `status` ENUM('active', 'revoked') NOT NULL DEFAULT 'active',
  `active_flag` TINYINT GENERATED ALWAYS AS (IF(`status` = 'active', 1, NULL)) STORED,
  `consent_version` VARCHAR(32) NULL,
  `consented_at` DATETIME(3) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `last_seen_at` DATETIME(3) NULL,
  `last_heartbeat_at` DATETIME(3) NULL,
  `last_heartbeat` JSON NULL,
  `revoked_at` DATETIME(3) NULL,
  `revoked_reason` VARCHAR(120) NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `devices_token_hash_key` (`token_hash`),
  UNIQUE KEY `devices_one_active_per_trainee_key` (`trainee_id`, `active_flag`),
  KEY `devices_trainee_id_status_idx` (`trainee_id`, `status`),
  KEY `devices_status_last_seen_at_idx` (`status`, `last_seen_at`),
  CONSTRAINT `devices_trainee_id_fkey` FOREIGN KEY (`trainee_id`) REFERENCES `trainees`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `sessions` (
  `id` CHAR(26) NOT NULL,
  `cohort_id` CHAR(26) NOT NULL,
  `trainer_id` CHAR(26) NOT NULL,
  `title` VARCHAR(160) NOT NULL,
  `scheduled_start` DATETIME(3) NOT NULL,
  `scheduled_end` DATETIME(3) NOT NULL,
  `started_at` DATETIME(3) NULL,
  `ended_at` DATETIME(3) NULL,
  `state` ENUM('scheduled', 'live', 'paused', 'ended', 'finalized', 'cancelled') NOT NULL DEFAULT 'scheduled',
  `short_id` CHAR(8) NULL,
  `live_short_id` CHAR(8) GENERATED ALWAYS AS (IF(`state` IN ('live', 'paused'), `short_id`, NULL)) STORED,
  `secret_key_version` INT NOT NULL DEFAULT 1,
  `policy_snapshot` JSON NULL,
  `finalized_at` DATETIME(3) NULL,
  `beacon_last_heartbeat_at` DATETIME(3) NULL,
  `beacon_device_label` VARCHAR(80) NULL,
  `beacon_host_token_hash` CHAR(64) NULL,
  `auto_closed_stale` BOOLEAN NOT NULL DEFAULT false,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `sessions_live_short_id_key` (`live_short_id`),
  KEY `sessions_cohort_id_state_idx` (`cohort_id`, `state`),
  KEY `sessions_trainer_id_idx` (`trainer_id`),
  KEY `sessions_short_id_state_idx` (`short_id`, `state`),
  KEY `sessions_state_scheduled_start_idx` (`state`, `scheduled_start`),
  KEY `sessions_state_ended_at_idx` (`state`, `ended_at`),
  CONSTRAINT `sessions_cohort_id_fkey` FOREIGN KEY (`cohort_id`) REFERENCES `cohorts`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `sessions_trainer_id_fkey` FOREIGN KEY (`trainer_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `device_events` (
  `id` CHAR(26) NOT NULL,
  `device_id` CHAR(26) NOT NULL,
  `session_id` CHAR(26) NULL,
  `type` ENUM('bt_off', 'bt_on', 'permission_revoked', 'permission_granted', 'battery_saver_on', 'battery_saver_off', 'app_foreground', 'app_background', 'scan_started', 'scan_stopped') NOT NULL,
  `at` DATETIME(3) NOT NULL,
  `meta` JSON NULL,
  PRIMARY KEY (`id`),
  KEY `device_events_device_id_at_idx` (`device_id`, `at`),
  KEY `device_events_session_id_at_idx` (`session_id`, `at`),
  CONSTRAINT `device_events_device_id_fkey` FOREIGN KEY (`device_id`) REFERENCES `devices`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `device_events_session_id_fkey` FOREIGN KEY (`session_id`) REFERENCES `sessions`(`id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `session_breaks` (
  `id` CHAR(26) NOT NULL,
  `session_id` CHAR(26) NOT NULL,
  `starts_at` DATETIME(3) NOT NULL,
  `ends_at` DATETIME(3) NOT NULL,
  `label` VARCHAR(120) NOT NULL,
  `created_by` CHAR(26) NOT NULL,
  PRIMARY KEY (`id`),
  KEY `session_breaks_session_id_idx` (`session_id`),
  CONSTRAINT `session_breaks_session_id_fkey` FOREIGN KEY (`session_id`) REFERENCES `sessions`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `session_breaks_created_by_fkey` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `session_pauses` (
  `id` CHAR(26) NOT NULL,
  `session_id` CHAR(26) NOT NULL,
  `paused_at` DATETIME(3) NOT NULL,
  `resumed_at` DATETIME(3) NULL,
  PRIMARY KEY (`id`),
  KEY `session_pauses_session_id_idx` (`session_id`),
  CONSTRAINT `session_pauses_session_id_fkey` FOREIGN KEY (`session_id`) REFERENCES `sessions`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `beacon_heartbeats` (
  `id` CHAR(26) NOT NULL,
  `session_id` CHAR(26) NOT NULL,
  `at` DATETIME(3) NOT NULL,
  `advertising` BOOLEAN NOT NULL,
  `last_slot` INT UNSIGNED NULL,
  `battery_pct` INT NULL,
  `errors` JSON NULL,
  PRIMARY KEY (`id`),
  KEY `beacon_heartbeats_session_id_at_idx` (`session_id`, `at`),
  CONSTRAINT `beacon_heartbeats_session_id_fkey` FOREIGN KEY (`session_id`) REFERENCES `sessions`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `beacon_outages` (
  `id` CHAR(26) NOT NULL,
  `session_id` CHAR(26) NOT NULL,
  `starts_at` DATETIME(3) NOT NULL,
  `ends_at` DATETIME(3) NOT NULL,
  `source` ENUM('heartbeat', 'auto', 'manual') NOT NULL,
  `note` VARCHAR(240) NULL,
  PRIMARY KEY (`id`),
  KEY `beacon_outages_session_id_idx` (`session_id`),
  CONSTRAINT `beacon_outages_session_id_fkey` FOREIGN KEY (`session_id`) REFERENCES `sessions`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `sightings` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `session_id` CHAR(26) NOT NULL,
  `device_id` CHAR(26) NOT NULL,
  `trainee_id` CHAR(26) NOT NULL,
  `slot` INT UNSIGNED NOT NULL,
  `slot_time` DATETIME(3) NOT NULL,
  `rssi` SMALLINT NULL,
  `verified` BOOLEAN NOT NULL,
  `source` ENUM('ble_token', 'ibeacon_region') NOT NULL,
  `app_state` ENUM('fg', 'bg', 'unknown') NOT NULL,
  `client_batch_id` CHAR(36) NOT NULL,
  `received_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `sightings_session_device_slot_source_key` (`session_id`, `device_id`, `slot`, `source`),
  KEY `sightings_session_trainee_slot_idx` (`session_id`, `trainee_id`, `slot`),
  KEY `sightings_session_slot_time_idx` (`session_id`, `slot_time`),
  CONSTRAINT `sightings_session_id_fkey` FOREIGN KEY (`session_id`) REFERENCES `sessions`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `sightings_device_id_fkey` FOREIGN KEY (`device_id`) REFERENCES `devices`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `sightings_trainee_id_fkey` FOREIGN KEY (`trainee_id`) REFERENCES `trainees`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `presence_intervals` (
  `id` CHAR(26) NOT NULL,
  `session_id` CHAR(26) NOT NULL,
  `trainee_id` CHAR(26) NOT NULL,
  `starts_at` DATETIME(3) NOT NULL,
  `ends_at` DATETIME(3) NOT NULL,
  `sighting_count` INT NOT NULL,
  `rssi_median` DECIMAL(5,2) NULL,
  PRIMARY KEY (`id`),
  KEY `presence_intervals_session_id_trainee_id_idx` (`session_id`, `trainee_id`),
  CONSTRAINT `presence_intervals_session_id_fkey` FOREIGN KEY (`session_id`) REFERENCES `sessions`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `presence_intervals_trainee_id_fkey` FOREIGN KEY (`trainee_id`) REFERENCES `trainees`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `attendance_records` (
  `id` CHAR(26) NOT NULL,
  `session_id` CHAR(26) NOT NULL,
  `trainee_id` CHAR(26) NOT NULL,
  `status` ENUM('present', 'partial', 'absent', 'excused') NOT NULL,
  `present_seconds` DECIMAL(10,2) NOT NULL,
  `active_seconds` DECIMAL(10,2) NOT NULL,
  `percent` DECIMAL(5,2) NOT NULL,
  `first_seen_at` DATETIME(3) NULL,
  `last_seen_at` DATETIME(3) NULL,
  `flags` JSON NOT NULL,
  `relay_code_verified_at` DATETIME(3) NULL,
  `computed_version` INT NOT NULL DEFAULT 1,
  `computed_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `override_status` ENUM('present', 'partial', 'absent', 'excused') NULL,
  `override_reason` VARCHAR(500) NULL,
  `overridden_by` CHAR(26) NULL,
  `overridden_at` DATETIME(3) NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `attendance_records_session_id_trainee_id_key` (`session_id`, `trainee_id`),
  KEY `attendance_records_trainee_id_idx` (`trainee_id`),
  CONSTRAINT `attendance_records_session_id_fkey` FOREIGN KEY (`session_id`) REFERENCES `sessions`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `attendance_records_trainee_id_fkey` FOREIGN KEY (`trainee_id`) REFERENCES `trainees`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `attendance_records_overridden_by_fkey` FOREIGN KEY (`overridden_by`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `audit_log` (
  `id` CHAR(26) NOT NULL,
  `actor_type` ENUM('user', 'device', 'system') NOT NULL,
  `actor_id` VARCHAR(64) NOT NULL,
  `action` VARCHAR(80) NOT NULL,
  `entity_type` VARCHAR(40) NOT NULL,
  `entity_id` VARCHAR(64) NOT NULL,
  `meta` JSON NULL,
  `ip` VARCHAR(64) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `audit_log_entity_type_entity_id_idx` (`entity_type`, `entity_id`),
  KEY `audit_log_actor_type_actor_id_idx` (`actor_type`, `actor_id`),
  KEY `audit_log_created_at_idx` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
