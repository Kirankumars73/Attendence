# Privacy & Compliance Guidance (DPDP Act 2023 + EU GDPR)

> **Important:** This document is engineering guidance, not legal advice. Have qualified legal counsel review and approve the final consent text, retention periods, and lawful-basis notices before public launch.

## 1. Purpose Limitation

Presence processes personal data solely to record session attendance and continuity while a scheduled training session is active.

## 2. Data Inventory

**Collected:**

- Trainee full name, cohort `external_id`, optional email.
- Enrolled device metadata: platform (`android` / `ios`), OS version, API level (used for version-aware BLE behavior on Android 8–16+), app version, optional coarse model label, optional preferred scan interval.
- BLE sightings: session ID, 30-second slot timestamp, RSSI signal strength (if provided), verification status, foreground/background state.
- Device health heartbeats: Bluetooth on/off, permission state, battery saver state, app state.
- Derived attendance intervals, status, percentages, relay-code verification timestamp, and audit trail of administrative actions.

**Explicitly NOT collected:**

- Bluetooth or Wi-Fi MAC addresses.
- GPS / precise or coarse geolocation coordinates.
- Contacts, call logs, SMS, photos, or other apps' data.
- Advertising IDs, third-party analytics, or ad SDK identifiers.

## 3. Retention Schedule (Default, Configurable via Env)

| Data Category                                     | Default Retention                      | Enforced By                              |
| ------------------------------------------------- | -------------------------------------- | ---------------------------------------- |
| Raw sightings & `device_events`                   | **30 days** after session finalization | `retentionPurgeJob` (counts logged only) |
| Presence intervals, attendance records, audit log | **12 months**                          | `retentionPurgeJob`                      |
| Unredeemed expired enrollment codes               | **7 days** past expiry                 | `expireEnrollmentCodesJob`               |
| Inactive devices                                  | Auto-revoked after **90 days**         | `autoRevokeStaleDevicesJob`              |

## 4. Regional Compliance Mapping

- **India — Digital Personal Data Protection Act, 2023 (DPDP):** Clear, affirmative, versioned notice and consent before any BLE scanning; plain-language withdrawal ("Leave programme"); data export, correction, and erasure workflows.
- **EU/EEA — GDPR:** Lawful basis determined by deploying organization (consent or legitimate interest/contract); data minimization (no MAC/location); records of processing; DPIA checklist completed prior to production; rights of access (`GET /v1/privacy/trainees/:id/export`), rectification (`PATCH /v1/trainees/:id`), and erasure (`POST /v1/privacy/trainees/:id/erase`).

## 5. Draft In-App Consent Text (`2026-12-v1`)

> **Before Presence starts scanning**
>
> **What we collect:** Your name, cohort ID, phone OS/version (to configure Bluetooth correctly), whether Bluetooth is on during a session, and time-stamped signals confirming your phone detected your trainer's beacon.
>
> **What we never collect:** Your location/GPS, Bluetooth or Wi-Fi hardware addresses (MAC), contacts, or other apps.
>
> **When scanning runs:** Only during your cohort's scheduled or live sessions (with a short buffer before and after). You can choose your preferred scan interval inside Settings within your cohort's allowed range.
>
> **Who sees it:** Only your assigned trainer and organization administrators.
>
> **How long it is kept:** Raw Bluetooth signals are deleted 30 days after a session is finalized. Attendance summaries are kept for 12 months.
>
> **Your rights:** You can leave the programme anytime in Settings, which immediately revokes this device's access. To request a copy, correction, or erasure of your data, contact your organization administrator.

## 6. Records of Processing Activities (RoPA) & DPIA Checklist

| Field                              | Detail                                                                                                                                                 |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Processing activity                | BLE proximity attendance & session continuity                                                                                                          |
| Data subjects                      | Enrolled trainees, trainers, organization admins                                                                                                       |
| Categories of personal data        | Roster identifiers, device platform/OS/app version, BLE sightings (slot + RSSI), device health heartbeats, attendance records                          |
| Special categories / excluded data | None collected (no MAC addresses, no GPS/location, no biometrics, no contacts)                                                                         |
| Recipients                         | Assigned cohort trainer and organization admins (`trainers` see only own cohorts)                                                                      |
| Security controls                  | Argon2id passwords, 15-min JWTs, rotating refresh tokens, peppered SHA-256 device/code hashes, TLS + HSTS, append-only `audit_log`, Pino log redaction |

**Pre-launch DPIA checklist (sign-off required by deploying controller):**

- [ ] Legal counsel approved regional consent notice (`DPDP Act 2023` / `EU GDPR` lawful basis).
- [ ] Organization retention overrides (`RETENTION_SIGHTINGS_DAYS`, `RETENTION_RECORDS_MONTHS`) verified.
- [ ] Least-privilege MySQL user (`audit_log` append-only) and encrypted daily backups active.
- [ ] Data-subject request contact channel published to trainees.

## 7. Data-Subject Request (DSR) Response Process

1. **Access / Portability (`GET /v1/privacy/trainees/:id/export`):** Admin or owning trainer verifies identity, exports JSON bundle (profile, device metadata, attendance records, intervals), and delivers within **15 days** (or stricter regional SLA).
2. **Rectification (`PATCH /v1/trainees/:id`):** Update trainee name, external ID, or email; action is recorded in `audit_log`.
3. **Withdrawal ("Leave programme" / `DELETE /device`):** Trainee revokes device immediately in-app; scanning stops and token is invalidated while historical attendance records remain until retention expiry or erasure request.
4. **Erasure (`POST /v1/privacy/trainees/:id/erase`):** Anonymises `fullName`, `fullNameNormalized`, and `email`, sets trainee `inactive`, revokes active device tokens, and writes an anonymised `privacy.erase` audit record while preserving aggregate attendance counts.
