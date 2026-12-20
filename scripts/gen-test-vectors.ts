import {
  computeBeaconToken,
  computeRelayCode,
  deriveSessionSecret,
  encodeBeaconPayload,
} from '../packages/shared/src/index.js';

const hexToBytes = (hex: string): Uint8Array => new Uint8Array(Buffer.from(hex, 'hex'));
const bytesToHex = (bytes: Uint8Array): string => Buffer.from(bytes).toString('hex');

const MASTER_KEY_HEX = '000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f';
const SESSION_ID = '01J00000000000000000000001';
const SHORT_ID = 'a1b2c3d4';

const masterKey = hexToBytes(MASTER_KEY_HEX);
const sessionSecret = deriveSessionSecret(masterKey, SESSION_ID);

console.log(`masterKeyHex:     ${MASTER_KEY_HEX}`);
console.log(`sessionId:        ${SESSION_ID}`);
console.log(`sessionSecretHex: ${bytesToHex(sessionSecret)}`);
console.log(`shortId:          ${SHORT_ID}`);
console.log('');
console.log('| # | slot | tokenHex (8B) | payloadHex (17B) | relayCode (6d) |');
console.log('| - | ---- | ------------- | ---------------- | -------------- |');

const slots = [
  0, 1, 42, 1000, 56_666_666, 56_666_667, 56_666_700, 59_000_000, 60_000_000, 65_535_000,
];
slots.forEach((slot, i) => {
  const token = computeBeaconToken(sessionSecret, slot);
  const payload = encodeBeaconPayload({ shortId: SHORT_ID, slot, token });
  const relayCode = computeRelayCode(sessionSecret, slot);
  console.log(
    `| ${i + 1} | ${slot} | \`${bytesToHex(token)}\` | \`${bytesToHex(payload)}\` | \`${relayCode}\` |`,
  );
});
