# Presence Beacon & Token Protocol

## Namespace

- **Service UUID:** `677ff323-2f2f-488b-a68e-d98ac527af99`
- **Slot duration:** `30,000 ms` (`slot = floor(unixMs / 30000)`)
- **Payload version:** `1`
- **Company ID (testing):** `0xFFFF` _(confirm during Phase 0 real-device spike)_

## Session Secret Derivation

```text
sessionSecret = HMAC-SHA256(masterKey[keyVersion], "presence/session/" || sessionId)
```

- Derived on demand on the server; **never** stored in the database.
- **Never** sent to trainee devices.
- Sent over TLS only to the session owner/admin when starting a session or performing beacon takeover.

## Rotating BLE Token (17-byte payload body)

```text
token = first 8 bytes of HMAC-SHA256(sessionSecret, "tok" || uint32_be(slot))
```

| Offset  | Size    | Field     | Description                                                 |
| ------- | ------- | --------- | ----------------------------------------------------------- |
| `0`     | 1 byte  | `version` | Payload version (`1`)                                       |
| `1..4`  | 4 bytes | `shortId` | Random session short ID (unique among live/paused sessions) |
| `5..8`  | 4 bytes | `slot`    | `uint32` big-endian slot number                             |
| `9..16` | 8 bytes | `token`   | Truncated HMAC-SHA256 token                                 |

Comparison is always constant-time (`constantTimeEqual`).

## On-Screen Rotating Relay Code (v1, Edge Case B2)

```text
digest    = HMAC-SHA256(sessionSecret, "otp" || uint32_be(slot))
offset    = digest[31] & 0x0f
binary    = ((digest[offset] & 0x7f) << 24) | (digest[offset+1] << 16)
            | (digest[offset+2] << 8) | digest[offset+3]
relayCode = leftPad6(binary % 1_000_000)
```

- Displayed on the trainer's live screen and Beacon Live view.
- Verified server-side via `POST /v1/device/relay-code` with `±1` slot tolerance and constant-time comparison.
- When `policy.requireRelayCode` is `true`, trainees without a verified code receive the `relayUnverified` flag.

## Test Vectors

Generated with `pnpm gen:vectors` (verified across `@presence/shared` and `apps/mobile`).

- `masterKeyHex`: `000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f`
- `sessionId`: `01J00000000000000000000001`
- `sessionSecretHex`: `59584ea4e7aee57bf4f52bf16069ee123505c0eb39b8918d83741536529ff2d6`
- `shortId`: `a1b2c3d4`

| #   | slot     | tokenHex (8B)      | payloadHex (17B)                     | relayCode (6d) |
| --- | -------- | ------------------ | ------------------------------------ | -------------- |
| 1   | 0        | `d691d663562155ac` | `01a1b2c3d400000000d691d663562155ac` | `323007`       |
| 2   | 1        | `f51c76fba458c77a` | `01a1b2c3d400000001f51c76fba458c77a` | `442848`       |
| 3   | 42       | `95be6f32bc5ede33` | `01a1b2c3d40000002a95be6f32bc5ede33` | `895655`       |
| 4   | 1000     | `0a763a394e15259a` | `01a1b2c3d4000003e80a763a394e15259a` | `521729`       |
| 5   | 56666666 | `37e9ad413aab6d20` | `01a1b2c3d40360aa2a37e9ad413aab6d20` | `755327`       |
| 6   | 56666667 | `dd0db4ac8b2b8104` | `01a1b2c3d40360aa2bdd0db4ac8b2b8104` | `187101`       |
| 7   | 56666700 | `16c4abacb8edb5de` | `01a1b2c3d40360aa4c16c4abacb8edb5de` | `573678`       |
| 8   | 59000000 | `02ddf74300f308a0` | `01a1b2c3d4038444c002ddf74300f308a0` | `336500`       |
| 9   | 60000000 | `cbc71407cd5b9e60` | `01a1b2c3d403938700cbc71407cd5b9e60` | `256087`       |
| 10  | 65535000 | `54ab48150b5ddfb1` | `01a1b2c3d403e7fc1854ab48150b5ddfb1` | `096285`       |
