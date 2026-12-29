/**
 * Every-block watch on the 19 hot mainnet accounts (2026-12-29).
 *
 * The snapshot is the live read at block 26734379 (2026-12-28 23:15:56 PST):
 * 97 watchlist accounts read, 19 with health factor at or below 1.02, top debt
 * $3,488,169.16 at health 1.000889. The list is fixed data so a changed hot
 * set is visible in one file.
 *
 * What this file guarantees:
 * - Every call reads the chain at the block number it is given. There is no
 *   15-minute timer and no reuse of the last reading for a newer block.
 * - Hosts are tried in order for one block. A failed host is named in the
 *   attempts list; another host is tried for the same block.
 * - When every host fails, the block is recorded `FAILED` with the error and
 *   no readings. It is never turned into a zero health factor, and the last
 *   good reading is not overwritten.
 *
 * Nothing here signs, sends or reads a key.
 */
import type { Address } from 'viem';

export const HOT_NINETEEN_BLOCK = 26734379;

/** Live-read hot accounts at block 26734379, health factor <= 1.02. */
export const HOT_NINETEEN_ACCOUNTS: readonly Address[] = [
  '0xe83f596297dc4ebbd97e7e17843716103cddbdf6',
  '0x47f6604c7e2a5ae066b9272dfd693dac5ca65292',
  '0x6ddb8eac7ad4f906d6de85a2faa9018eeeb9cadc',
  '0x25d84ad48ec789cf91b2d0b288cdbbd1a9819191',
  '0x35cc2deae6c2f9f36ab9c3715e86c1733f5d8804',
  '0xafbf278e06d2269aba2a4898afbab2ecb2584924',
  '0x4998ff53c34e25495c21652be7ce63b0e40b0995',
  '0xd37505ca07d60a1d0e7a129efb245bb693034e89',
  '0x1b5799899fce13c8ea3e22f1d825dbd22f3f7881',
  '0x91cfacede08eceb5c809baf8c8062bd7cc7f0faa',
  '0xb9ab2491935fba03920cd66c206aa98a25c501f2',
  '0x1a557354c5b8d7df38ea914209e416dc7065b158',
  '0xe264b8fc58aede758399adb3859418bc598cf8ee',
  '0x525fa73b7ae1d048aeeb339fab32f5e6f79e47f2',
  '0xba482cae263659b3226c919b9229a27c76217d7d',
  '0x68e7e72938db36a5cbbca7b52c71dbbaadfb8264',
  '0xe37ef305844d71d67b75b2c364b70a802fec9e5d',
  '0x2de2ee9153e603a5ca98d6fbfde23e00a44a4a12',
  '0xbc812f5b591decb7289ca6d6dd569977bceea9e7',
];

const ADDRESS_PATTERN = /^0x[0-9a-fA-F]{40}$/;

export interface HotNineteenAccount {
  address: Address;
  healthFactor?: number;
  debtUsd?: number;
}

export interface HotNineteenSnapshot {
  chainId: 1;
  block: number;
  accounts: HotNineteenAccount[];
}

interface RawHotNineteen {
  chain?: { id?: unknown };
  block?: unknown;
  accounts?: unknown;
}

/** Validate a hot-19 JSON snapshot. Throws plainly when the set is not the measured 19. */
export function hotNineteenFromJson(raw: unknown): HotNineteenSnapshot {
  if (typeof raw !== 'object' || raw === null) throw new Error('hot-19 snapshot must be an object');
  const record = raw as RawHotNineteen;
  if (record.chain?.id !== 1) throw new Error('hot-19 snapshot must be chain id 1 (Ethereum mainnet)');
  if (String(record.block) !== String(HOT_NINETEEN_BLOCK)) {
    throw new Error(`hot-19 snapshot block must be ${HOT_NINETEEN_BLOCK}, got ${String(record.block)}`);
  }
  if (!Array.isArray(record.accounts)) throw new Error('hot-19 snapshot accounts must be an array');
  if (record.accounts.length !== 19) {
    throw new Error(`hot-19 snapshot must hold 19 accounts, got ${record.accounts.length}`);
  }
  const seen = new Set<string>();
  const accounts: HotNineteenAccount[] = [];
  for (const row of record.accounts) {
    if (typeof row !== 'object' || row === null) throw new Error('hot-19 account row must be an object');
    const entry = row as { address?: unknown; healthFactor?: unknown; debtUsd?: unknown };
    if (typeof entry.address !== 'string' || !ADDRESS_PATTERN.test(entry.address)) {
      throw new Error(`hot-19 account address is not a 20-byte hex address: ${String(entry.address)}`);
    }
    const address = entry.address.toLowerCase() as Address;
    if (seen.has(address)) throw new Error(`duplicate hot-19 account ${address}`);
    seen.add(address);
    accounts.push({
      address,
      ...(typeof entry.healthFactor === 'number' ? { healthFactor: entry.healthFactor } : {}),
      ...(typeof entry.debtUsd === 'number' ? { debtUsd: entry.debtUsd } : {}),
    });
  }
  return { chainId: 1, block: HOT_NINETEEN_BLOCK, accounts };
}

/** One account's fresh health reading at one block, from one host. */
export interface HostHealthReading {
  address: Address;
  healthFactor: number;
  healthFactorRaw: bigint;
  debtUsd: number;
  block: number;
  host: string;
}

/** One read host. It either answers every requested account at the block or throws. */
export interface BlockHealthHost {
  host: string;
  read: (accounts: readonly Address[], block: number) => Promise<HostHealthReading[]>;
}

export interface HostAttempt {
  host: string;
  ok: boolean;
  ms: number;
  error?: string;
}

export type BlockReadResult =
  | {
      status: 'OK';
      block: number;
      host: string;
      readings: HostHealthReading[];
      attempts: HostAttempt[];
      ms: number;
    }
  | {
      status: 'FAILED';
      block: number;
      host?: string;
      readings?: undefined;
      error: string;
      attempts: HostAttempt[];
      ms: number;
    };

function firstLine(error: unknown): string {
  if (error instanceof Error) return error.message.split('\n')[0] ?? error.name;
  return String(error);
}

function validateReadings(input: {
  readings: HostHealthReading[];
  accounts: readonly Address[];
  block: number;
  host: string;
}): string | undefined {
  if (input.readings.length !== input.accounts.length) {
    return `host ${input.host} returned ${input.readings.length} readings for ${input.accounts.length} accounts`;
  }
  const wanted = new Set(input.accounts.map((account) => account.toLowerCase()));
  const got = new Set<string>();
  for (const reading of input.readings) {
    const address = reading.address.toLowerCase();
    if (!wanted.has(address)) return `host ${input.host} returned an unrequested account ${address}`;
    if (got.has(address)) return `host ${input.host} returned duplicate account ${address}`;
    if (reading.block !== input.block) {
      return `host ${input.host} returned reading at block ${reading.block} for requested block ${input.block}`;
    }
    if (!Number.isFinite(reading.healthFactor)) {
      return `host ${input.host} returned a non-finite health factor for ${address}`;
    }
    got.add(address);
  }
  if (got.size !== wanted.size) return `host ${input.host} returned an incomplete account set`;
  return undefined;
}

/**
 * Read fresh health at `block`, retrying another host after any failure.
 *
 * A host fails when its read throws or returns an incomplete, wrong-block or
 * malformed answer. Every attempt is recorded. If all hosts fail the result is
 * `FAILED` and has no readings; it is never converted to zero.
 */
export async function readHotHealthAtBlock(input: {
  block: number;
  accounts: readonly Address[];
  hosts: readonly BlockHealthHost[];
  now?: () => number;
}): Promise<BlockReadResult> {
  const now = input.now ?? (() => Date.now());
  const started = now();
  const attempts: HostAttempt[] = [];
  let lastHost: string | undefined;
  let lastError = 'no read hosts configured';
  for (const host of input.hosts) {
    lastHost = host.host;
    const attemptStarted = now();
    try {
      const readings = await host.read(input.accounts, input.block);
      const invalid = validateReadings({ readings, accounts: input.accounts, block: input.block, host: host.host });
      if (invalid !== undefined) throw new Error(invalid);
      attempts.push({ host: host.host, ok: true, ms: now() - attemptStarted });
      return {
        status: 'OK',
        block: input.block,
        host: host.host,
        readings: readings.map((reading) => ({ ...reading, address: reading.address.toLowerCase() as Address })),
        attempts,
        ms: now() - started,
      };
    } catch (error) {
      const message = firstLine(error);
      attempts.push({ host: host.host, ok: false, ms: now() - attemptStarted, error: message });
      lastError = message;
    }
  }
  return {
    status: 'FAILED',
    block: input.block,
    ...(lastHost === undefined ? {} : { host: lastHost }),
    error: lastError,
    attempts,
    ms: now() - started,
  };
}

/**
 * Watches the fixed hot accounts at every block handed to it.
 *
 * The watcher keeps the last good reading per account and a full record for
 * every block. A failed block is listed in `failedBlocks`; it does not change
 * `latest`, so downstream code can see the gap instead of a zero.
 */
export class EveryBlockWatcher {
  readonly records: BlockReadResult[] = [];
  readonly failedBlocks: number[] = [];
  readonly latest = new Map<string, HostHealthReading>();
  readonly accounts: readonly Address[];
  readonly hosts: readonly BlockHealthHost[];

  constructor(input: { accounts: readonly Address[]; hosts: readonly BlockHealthHost[] }) {
    this.accounts = input.accounts.map((account) => account.toLowerCase() as Address);
    this.hosts = input.hosts;
  }

  get failedCount(): number {
    return this.failedBlocks.length;
  }

  get okCount(): number {
    return this.records.length - this.failedBlocks.length;
  }

  async handleBlock(block: number, nowMs: number = Date.now()): Promise<BlockReadResult> {
    const result = await readHotHealthAtBlock({
      block,
      accounts: this.accounts,
      hosts: this.hosts,
      now: () => nowMs,
    });
    this.records.push(result);
    if (result.status === 'OK') {
      for (const reading of result.readings) this.latest.set(reading.address, reading);
    } else {
      this.failedBlocks.push(block);
    }
    return result;
  }

  /** Accounts whose latest good reading is below 1.00. */
  crossed(latest: ReadonlyMap<string, HostHealthReading> = this.latest): HostHealthReading[] {
    return [...latest.values()].filter((reading) => reading.healthFactor < 1);
  }
}
