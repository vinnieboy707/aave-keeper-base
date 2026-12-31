// PURPOSE: Operator script that runs hub for aave-keeper-base.
/**
 * The keeper's device on the Chronos hub, from the operator's side.
 *
 *   npm run hub:enroll                 make this host's Ed25519 key once (mode 600) and enroll it
 *   npm run hub:enroll -- --name NAME  the same, with the name the owner sees in the portal
 *   npm run hub:check                  one signed status row and one instruction read, to prove it live
 *
 * Both read HUB_INGEST_URL and HUB_DEVICE_KEY_FILE. The key is never printed:
 * only the public key's first characters, the device id and the pairing code.
 * The release address is the ingest address with `ingest` replaced by `release`
 * (chronos-console PR #23, "The keeper signing contract", step 2). Nothing here
 * signs, sends or funds a transaction.
 */
import { hostname } from 'node:os';
import {
  cleanDeviceName,
  createOrLoadDeviceKey,
  enrollDevice,
  hubConfigFromEnv,
  loadDeviceKey,
  postSigned,
  type DeviceKey,
} from '../src/hub-loop.js';
import { loadDotEnv } from '../src/config.js';

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index === -1 ? undefined : process.argv[index + 1];
}

async function enroll(releaseUrl: string, key: DeviceKey): Promise<void> {
  const name = cleanDeviceName(arg('--name') ?? `keeper-${hostname()}`);
  const answer = await enrollDevice(releaseUrl, key, name);
  if (!answer.ok) throw new Error(`enroll refused: ${answer.reason}`);
  console.log(`hub: device ${answer.id} (${name}) is ${answer.status}; pairing code ${answer.code}`);
  console.log('hub: the owner approves it as the keeper, once, in the Supabase SQL editor:');
  console.log(`select public.loop_device_assign('${answer.code.replace(/[^A-Z0-9-]/gi, '')}', 'keeper', true);`);
  console.log('hub: then prove it from this host with: npm run hub:check');
}

async function check(ingestUrl: string, decisionsUrl: string, key: DeviceKey): Promise<void> {
  const at = Date.now();
  const row = {
    kind: 'status',
    mode: 'mock',
    severity: 'info',
    subject: `hub:check from ${hostname().slice(0, 80)}`,
    payload: { check: true, note: 'a proof row from npm run hub:check; no keeper pass and no transaction' },
    idempotency_key: `check:${at}`,
  };
  const write = await postSigned(ingestUrl, { loop: 'event', rows: [row] }, key, { timeoutMs: 10_000 });
  if (!write.ok) throw new Error(`ingest refused the signed row: ${write.reason}`);
  const results = Array.isArray(write.body.results) ? write.body.results : [];
  console.log(`hub: ingest answered ${write.status} for project ${String(write.body.project ?? '?')}: ${JSON.stringify(results)}`);
  if (write.body.project !== 'keeper') {
    throw new Error(`the hub filed this device under ${String(write.body.project ?? '?')}, not keeper: run loop_device_assign`);
  }
  const read = await postSigned(decisionsUrl, { op: 'instructions' }, key, { timeoutMs: 10_000 });
  if (!read.ok) throw new Error(`decisions refused the signed read: ${read.reason}`);
  const list = Array.isArray(read.body.instructions) ? read.body.instructions : [];
  console.log(`hub: decisions answered ${read.status}: ${list.length} open instruction(s) for ${String(read.body.project ?? '?')} (read only; none was closed)`);
  console.log('hub: LIVE — the keeper device signs, the hub verifies, and the row is filed under keeper');
}

async function main(): Promise<void> {
  loadDotEnv();
  const command = process.argv[2];
  const found = hubConfigFromEnv();
  if (!found.enabled) throw new Error(found.reason);
  const { config } = found;
  if (command === 'enroll') {
    const made = createOrLoadDeviceKey(config.keyFile);
    if (!made.ok) throw new Error(made.reason);
    console.log(`hub: ${made.created ? 'made a new' : 'using the existing'} device key at ${config.keyFile} (mode 600, never printed); public key …${made.key.pub.slice(-12)}`);
    await enroll(config.releaseUrl, made.key);
    return;
  }
  if (command === 'check') {
    const loaded = loadDeviceKey(config.keyFile);
    if (!loaded.ok) throw new Error(loaded.reason);
    await check(config.ingestUrl, config.decisionsUrl, loaded.key);
    return;
  }
  throw new Error('usage: tsx scripts/hub.ts enroll [--name NAME] | check');
}

main().catch((err: unknown) => {
  console.error(`hub: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`);
  process.exitCode = 1;
});
