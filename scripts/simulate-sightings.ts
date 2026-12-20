/**
 * Load & burst simulator (Section 15):
 *   Simulates N devices uploading sightings (up to 200 items/batch) to POST /v1/device/sightings.
 *   Requires a running Presence API + MySQL 8 and seeded device tokens JSON file.
 *
 * Usage:
 *   API_URL=http://127.0.0.1:4000 SESSION_SHORT_ID=deadbeef SESSION_SECRET_B64=... \
 *   DEVICE_TOKENS_FILE=./tokens.json pnpm simulate
 */
import fs from 'node:fs';
import crypto from 'node:crypto';
import { computeBeaconToken, slotFromMs } from '../packages/shared/src/index.js';

interface Args {
  apiUrl: string;
  shortId: string;
  secret: Uint8Array;
  deviceTokens: string[];
  batchSize: number;
  startSlot: number;
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, idx)] ?? 0;
}

async function runBurst(args: Args): Promise<void> {
  const latencies: number[] = [];
  let errors = 0;
  let duplicates = 0;
  let accepted = 0;

  await Promise.all(
    args.deviceTokens.map(async (deviceToken) => {
      const items = Array.from({ length: args.batchSize }, (_, i) => {
        const slot = args.startSlot + i * 2; // 1 sighting per minute across 4h (200 max/batch)
        const tokenHex = Buffer.from(computeBeaconToken(args.secret, slot)).toString('hex');
        return {
          sessionShortId: args.shortId,
          slot,
          token: tokenHex,
          rssi: -55 - (i % 20),
          verified: true,
          source: 'ble_token',
          appState: 'bg',
        };
      });
      const started = performance.now();
      const res = await fetch(`${args.apiUrl}/v1/device/sightings`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Device ${deviceToken}`,
          'X-Platform': 'android',
          'X-App-Version': '0.1.0',
        },
        body: JSON.stringify({
          clientBatchId: crypto.randomUUID(),
          items,
        }),
      });
      latencies.push(performance.now() - started);
      if (!res.ok) {
        errors += 1;
        return;
      }
      const body = (await res.json()) as { results: Array<{ status: string }> };
      for (const r of body.results) {
        if (r.status === 'accepted') accepted += 1;
        if (r.status === 'duplicate') duplicates += 1;
      }
    }),
  );

  console.log(
    JSON.stringify(
      {
        devices: args.deviceTokens.length,
        batchSize: args.batchSize,
        accepted,
        duplicates,
        errors,
        p50Ms: Number(percentile(latencies, 50).toFixed(1)),
        p95Ms: Number(percentile(latencies, 95).toFixed(1)),
        maxMs: Number(Math.max(0, ...latencies).toFixed(1)),
      },
      null,
      2,
    ),
  );
}

async function main(): Promise<void> {
  const apiUrl = process.env.API_URL ?? 'http://127.0.0.1:4000';
  const shortId = process.env.SESSION_SHORT_ID;
  const secretB64 = process.env.SESSION_SECRET_B64;
  const tokensFile = process.env.DEVICE_TOKENS_FILE;
  if (!shortId || !secretB64 || !tokensFile) {
    console.log(
      'Missing env vars. Set API_URL, SESSION_SHORT_ID, SESSION_SECRET_B64, DEVICE_TOKENS_FILE.',
    );
    process.exitCode = 1;
    return;
  }
  const deviceTokens = JSON.parse(fs.readFileSync(tokensFile, 'utf8')) as string[];
  const secret = new Uint8Array(Buffer.from(secretB64, 'base64'));
  const startSlot = slotFromMs(Date.now()) - 480;
  await runBurst({ apiUrl, shortId, secret, deviceTokens, batchSize: 200, startSlot });
}

main().catch((err: unknown) => {
  console.error(err);
  process.exitCode = 1;
});
