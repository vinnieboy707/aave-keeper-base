// PURPOSE: Operator script that runs arb spray measure for aave-keeper-base.
/**
 * Small flash-loan spray measurement (npm run spray:measure).
 *
 * Read-only. Summarises raw `arb:scan --json` samples with n, the read window in
 * California time, the blocks and RPC hosts read, the latest cost breakdown and
 * the gross gap needed to clear every cost. It can read saved JSON samples with
 * `--sample-dir` or run the read-only scanner itself with `--live`.
 *
 *   npm run spray:measure -- --sample-dir /tmp/spray-samples --out data/arb-spray-measurement-2026-12-27.json
 *   npm run spray:measure -- --live --samples 3 --sizes 100,1000 --out data/arb-spray-measurement-2026-12-27.json
 *
 * Nothing here signs, sends, reads a key or calls a paid service. A failed scan
 * is FAILED with its reason and is never treated as zero.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  formatSprayMeasurement,
  summarizeSprayMeasurements,
  type ScannerChainReport,
} from '../src/arb-spray-measure.js';
import { redactSecrets } from '../src/logger.js';

interface Args {
  sampleDir?: string;
  live: boolean;
  samples: number;
  sizes: number[];
  out?: string;
  source?: string;
  json: boolean;
  requireClear: boolean;
}

function argValue(argv: readonly string[], flag: string): string | undefined {
  const index = argv.indexOf(flag);
  if (index < 0) return undefined;
  const value = argv[index + 1];
  if (value === undefined || value.startsWith('--')) throw new Error(`${flag} needs a value`);
  return value;
}

function parseArgs(argv: readonly string[]): Args {
  const valueFlags = new Set(['--sample-dir', '--samples', '--sizes', '--out', '--source']);
  const switchFlags = new Set(['--live', '--json', '--require-clear']);
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === undefined) continue;
    if (switchFlags.has(token)) continue;
    if (valueFlags.has(token)) {
      const value = argv[index + 1];
      if (value === undefined || value.startsWith('--')) throw new Error(`${token} needs a value`);
      index += 1;
      continue;
    }
    throw new Error(token.startsWith('--') ? `unknown option ${token}` : `unexpected positional argument ${token}`);
  }
  const sampleDir = argValue(argv, '--sample-dir');
  const live = argv.includes('--live');
  if (live && sampleDir !== undefined) throw new Error('use either --live or --sample-dir, not both');
  if (!live && sampleDir === undefined) throw new Error('pass --live or --sample-dir DIR');
  const samplesRaw = argValue(argv, '--samples');
  const samples = samplesRaw === undefined ? 3 : Number(samplesRaw);
  if (!Number.isInteger(samples) || samples < 1 || samples > 50) {
    throw new Error(`--samples must be a whole number from 1 to 50, got ${String(samplesRaw)}`);
  }
  const sizesRaw = argValue(argv, '--sizes') ?? '100,1000';
  const sizes = sizesRaw.split(',').map((part) => Number(part.trim()));
  if (sizes.length === 0 || sizes.some((size) => !Number.isFinite(size) || size <= 0)) {
    throw new Error(`--sizes must be comma-separated positive numbers, got ${JSON.stringify(sizesRaw)}`);
  }
  return {
    ...(sampleDir === undefined ? {} : { sampleDir }),
    live,
    samples,
    sizes,
    ...(argValue(argv, '--out') === undefined ? {} : { out: argValue(argv, '--out') }),
    ...(argValue(argv, '--source') === undefined ? {} : { source: argValue(argv, '--source') }),
    json: argv.includes('--json'),
    requireClear: argv.includes('--require-clear'),
  };
}

function loadReportsFromDir(dir: string): { reports: ScannerChainReport[]; files: number } {
  if (!existsSync(dir)) throw new Error(`sample directory does not exist: ${dir}`);
  const files = readdirSync(dir).filter((name) => name.endsWith('.json')).sort();
  if (files.length === 0) throw new Error(`sample directory has no JSON files: ${dir}`);
  const reports: ScannerChainReport[] = [];
  for (const file of files) {
    const parsed: unknown = JSON.parse(readFileSync(join(dir, file), 'utf8'));
    if (!Array.isArray(parsed)) throw new Error(`${file} is not a JSON array of scanner reports`);
    for (const item of parsed) reports.push(item as ScannerChainReport);
  }
  return { reports, files: files.length };
}

function runLive(args: Args): { reports: ScannerChainReport[]; files: number } {
  const dir = mkdtempSync(join(tmpdir(), 'arb-spray-measure-'));
  const reports: ScannerChainReport[] = [];
  let files = 0;
  try {
    for (const size of args.sizes) {
      for (const executable of [false, true]) {
        for (let sample = 1; sample <= args.samples; sample += 1) {
          const scanArgs = ['run', '--silent', 'arb:scan', '--', '--chain', 'all', '--size-usd', String(size)];
          if (executable) scanArgs.push('--executable');
          scanArgs.push('--json');
          const result = spawnSync('npm', scanArgs, { encoding: 'utf8', timeout: 180_000, maxBuffer: 16 * 1024 * 1024 });
          const out = result.stdout ?? '';
          let parsed: unknown;
          try {
            parsed = JSON.parse(out);
          } catch {
            throw new Error(
              `arb:scan sample size ${size} ${executable ? 'executable' : 'quote'} #${sample} printed no JSON (exit ${String(result.status)}): ${redactSecrets((result.stderr ?? '').split('\n')[0] ?? '')}`,
            );
          }
          if (!Array.isArray(parsed) || parsed.length === 0) {
            throw new Error(
              `arb:scan sample size ${size} ${executable ? 'executable' : 'quote'} #${sample} returned no reports (exit ${String(result.status)})`,
            );
          }
          writeFileSync(join(dir, `${size}-${executable ? 'executable' : 'quote'}-${sample}.json`), JSON.stringify(parsed));
          for (const item of parsed) reports.push(item as ScannerChainReport);
          files += 1;
        }
      }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return { reports, files };
}

function main(): void {
  const args = parseArgs(process.argv.slice(2));
  const loaded = args.live
    ? runLive(args)
    : loadReportsFromDir(args.sampleDir ?? '');
  const source =
    args.source ??
    (args.live
      ? `arb:scan --chain all --size-usd ${args.sizes.join(', ')} (quote and --executable modes), ${args.samples} samples each; read-only public RPC; see route rpcHosts and blocks`
      : `saved arb:scan --json reports (${loaded.files} files) from ${args.sampleDir ?? ''}; read-only public RPC endpoints named per route`);
  const summary = summarizeSprayMeasurements(loaded.reports, {
    sampleFiles: loaded.files,
    source,
    generatedAtMs: Date.now(),
  });
  if (args.out !== undefined) {
    mkdirSync(dirname(args.out), { recursive: true });
    writeFileSync(args.out, `${JSON.stringify(summary, null, 2)}\n`, 'utf8');
  }
  if (args.json) console.log(JSON.stringify(summary, null, 2));
  else for (const line of formatSprayMeasurement(summary)) console.log(line);
  if (args.out !== undefined) console.log(`measurement written: ${args.out}`);
  if (args.requireClear && !summary.sufficient) {
    console.error('FAILED: no measured route cleared the zero line; the fire cannot stay lit from this arbitrage');
    process.exitCode = 1;
  }
}

try {
  main();
} catch (error) {
  const message = error instanceof Error ? (error.message.split(/\r?\n/)[0] ?? error.name) : String(error);
  console.error(`spray measurement FAILED: ${redactSecrets(message)}`);
  process.exitCode = 1;
}
