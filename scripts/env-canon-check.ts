// PURPOSE: Operator script that runs env canon check for aave-keeper-base.
/**
 * Env canon check (m339).
 *
 *   npm run check:env-canon
 *   tsx scripts/env-canon-check.ts --root <scratch copy>
 *
 * Fails when:
 *   1. a name documented in .env.example is not in data/env-canon.json;
 *   2. a canon entry is neither in .env.example nor in docs/KEYS.md;
 *   3. a required name is not documented in .env.example;
 *   4. any src/ or scripts/ file reads an env name the canon does not list;
 *   5. CHAIN_ID and FLASH_LIQUIDATOR name two different chains in this project's .env or environment.
 *
 * Prints the canon count, the required count and every unknown name read.
 * Never prints a value.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { documentedKeys, parseEnvText } from '../src/secrets.js';
import { chainContractEnvProblem, envNamesReadInSource, loadEnvCanon, unknownEnvReads, ENV_CANON_PATH } from '../src/env-canon.js';

function argRoot(): string {
  const index = process.argv.indexOf('--root');
  return index === -1 ? process.cwd() : resolve(process.argv[index + 1] ?? '');
}

const root = argRoot();
const read = (rel: string): string => readFileSync(join(root, rel), 'utf8');
const problems: string[] = [];

let canon;
try {
  canon = loadEnvCanon(root);
} catch (error) {
  console.error(`env-canon FAILED: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}

const examplePath = join(root, '.env.example');
const keysPath = join(root, 'docs/KEYS.md');
const exampleNames = new Set(existsSync(examplePath) ? documentedKeys(read('.env.example')) : []);
if (exampleNames.size === 0) problems.push('.env.example documents no env names');
const keysText = existsSync(keysPath) ? read('docs/KEYS.md') : '';
if (keysText === '') problems.push('docs/KEYS.md is missing or empty');

const canonNames = new Set(canon.entries.map((entry) => entry.name));
for (const name of [...exampleNames].sort()) {
  if (!canonNames.has(name)) problems.push(`.env.example documents ${name}, which is not in ${ENV_CANON_PATH}`);
}
for (const entry of canon.entries) {
  if (entry.kind !== 'runtime' && !exampleNames.has(entry.name) && !keysText.includes(entry.name)) {
    problems.push(`${ENV_CANON_PATH} setting entry ${entry.name} is neither in .env.example nor in docs/KEYS.md`);
  }
  if (entry.required && !exampleNames.has(entry.name)) {
    problems.push(`required name ${entry.name} is not documented in .env.example`);
  }
}

const files: { file: string; text: string }[] = [];
for (const dir of ['src', 'scripts']) {
  const full = join(root, dir);
  if (!existsSync(full)) continue;
  for (const name of readdirSync(full).sort()) {
    if (!/\.(ts|mjs)$/.test(name)) continue;
    files.push({ file: `${dir}/${name}`, text: read(`${dir}/${name}`) });
  }
}
const readNames = new Set<string>();
for (const source of files) for (const name of envNamesReadInSource(source.text)) readNames.add(name);
for (const entry of canon.entries) {
  if (entry.kind === 'runtime' && !readNames.has(entry.name)) {
    problems.push(`${ENV_CANON_PATH} runtime entry ${entry.name} is not read by any src/ or scripts/ file`);
  }
}
const unknown = unknownEnvReads(files, canon);
for (const hit of unknown) problems.push(`unknown env name read ${hit.name} in ${hit.file}`);

// The phone kept CHAIN_ID=8453 beside the Ethereum mainnet contract, so every
// live read pointed at a real contract on the wrong chain. Check the active
// project .env and process environment here before a command starts.
const activeEnv: Record<string, string | undefined> = {};
const dotEnvPath = join(root, '.env');
if (existsSync(dotEnvPath)) {
  for (const entry of parseEnvText(readFileSync(dotEnvPath, 'utf8'))) activeEnv[entry.key] = entry.raw;
}
for (const [name, value] of Object.entries(process.env)) {
  if (value !== undefined && value.trim() !== '') activeEnv[name] = value;
}
const chainProblem = chainContractEnvProblem(activeEnv);
if (chainProblem !== undefined) problems.push(chainProblem);

const requiredCount = canon.entries.filter((entry) => entry.required).length;
if (problems.length > 0) {
  console.error(`env-canon FAILED: ${problems.length} problem(s), ${unknown.length} unknown name read(s)`);
  for (const problem of problems) console.error(`  - ${problem}`);
  console.error(`canon: ${canon.entries.length} entries, ${requiredCount} required`);
  process.exit(1);
}
console.log(
  `env-canon OK: ${canon.entries.length} entries (${requiredCount} required, ${canon.entries.length - requiredCount} optional), ` +
    `${exampleNames.size} documented in .env.example, ${files.length} source files scanned, 0 unknown names read`,
);
