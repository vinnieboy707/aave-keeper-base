/**
 * The documentation contract: one spec, generated pages, and the rules that keep
 * them true.
 *
 * `spec/keeper.spec.json` is the source of truth for the contract's ABI, the
 * addresses it lives at, the numbers that matter, every error and every event.
 * This module renders that spec into `docs/REFERENCE.md` and `docs/ERRORS.md` and
 * holds the five drift rules that `npm run check:spec` applies.
 *
 * The split of work matters. Machine-readable facts — signatures, inputs, events,
 * errors — come from the compiled artifact through the spec, never from a person
 * retyping an ABI. What cannot be derived from bytecode — what a function is for,
 * what an error means, what the caller should do — is authored in the same spec
 * file, so a change to behaviour forces a change next to the words that describe
 * it. The checks are here rather than in the script so a test can run them against
 * a doctored spec without writing a file.
 *
 * Nothing here reaches the network. The proof that a live address holds the code
 * in the spec is `npm run verify:contract`, which needs an RPC.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

export const SPEC_PATH = 'spec/keeper.spec.json';
export const ARTIFACT_PATH = 'contracts/build/contracts_FlashLiquidator_sol_FlashLiquidator.abi';
export const REFERENCE_PATH = 'docs/REFERENCE.md';
export const ERRORS_PATH = 'docs/ERRORS.md';
export const CHANGELOG_PATH = 'docs/CHANGELOG.md';

/** The line every generated file carries, naming the script that wrote it. */
export const GENERATED_BY = 'scripts/docs-gen.ts';

export interface AbiInput {
  name: string;
  type: string;
  indexed?: boolean;
  components?: AbiInput[];
}

export interface AbiEntry {
  type: string;
  name?: string;
  stateMutability?: string;
  inputs?: AbiInput[];
  outputs?: AbiInput[];
}

export interface SpecNumber {
  value: number | number[];
  unit?: string;
  source: string;
}

export interface Deployment {
  label: string;
  address: string;
  state: string;
  block: number;
  at: string;
  tx: string | null;
  codeBytes: number;
  floorBps: number;
  owner: string;
  operator: string;
  note?: string;
}

export interface FunctionDoc {
  summary: string;
  caller: string;
  inputs: Record<string, string>;
  reverts: string[];
  emits: string[];
}

export interface Spec {
  specVersion: number;
  updated: string;
  chain: {
    name: string;
    id: number;
    rpcEnv: string;
    addressesNote?: string;
    contracts?: Record<string, { address: string; source: string }>;
  };
  deployments: Record<string, Deployment>;
  contract: {
    name: string;
    source: string;
    artifact: string;
    settings: string;
    abi: AbiEntry[];
    constructor?: { summary: string; inputs: Record<string, string>; reverts: string[]; note?: string };
    functions: Record<string, FunctionDoc>;
    events: Record<string, { when: string }>;
  };
  errors: { name: string; signature: string; cause: string; fix: string }[];
  numbers: Record<string, SpecNumber>;
  swapPaths: { label: string; bytes: string; hash: string; allowed: boolean; allowedAt: string; tx: string; block: number }[];
  docAddresses?: { address: string; why: string }[];
  docClaims: { file: string; contains: string }[];
  unmeasured: { what: string; why: string }[];
}

export interface DocText {
  file: string;
  text: string;
}

/** The spec as written (hashed byte-for-byte) and parsed. */
export function readSpec(root = '.'): { raw: string; spec: Spec } {
  const raw = readFileSync(join(root, SPEC_PATH), 'utf8');
  return { raw, spec: JSON.parse(raw) as Spec };
}

/** The ABI the compiler emitted. A named failure when the build is missing. */
export function artifactAbi(root = '.'): AbiEntry[] {
  const file = join(root, ARTIFACT_PATH);
  if (!existsSync(file)) {
    throw new Error(
      `${ARTIFACT_PATH} is missing: run \`npm run compile:contract\` first. The spec takes its ABI from the ` +
        'compiled artifact, so there is nothing to compare without one.',
    );
  }
  return JSON.parse(readFileSync(file, 'utf8')) as AbiEntry[];
}

/** Sorted by type and name, so a comparison does not fail on artifact order. */
export function normalizeAbi(abi: AbiEntry[]): AbiEntry[] {
  return [...abi].sort((a, b) => `${a.type}:${a.name ?? ''}`.localeCompare(`${b.type}:${b.name ?? ''}`));
}

function typeOf(input: AbiInput): string {
  if (input.type === 'tuple') return `(${(input.components ?? []).map(typeOf).join(',')})`;
  if (input.type === 'tuple[]') return `(${(input.components ?? []).map(typeOf).join(',')})[]`;
  return input.type;
}

/** Canonical Solidity signature: `name(type,type)`, tuples expanded in place. */
export function signatureOf(entry: AbiEntry): string {
  return `${entry.name ?? ''}(${(entry.inputs ?? []).map(typeOf).join(',')})`;
}

/** `liquidate(Params p)` — the shape a reader writes, with the ABI types beside it. */
function humanSignature(entry: AbiEntry): string {
  const args = (entry.inputs ?? []).map((input) => `${input.type === 'tuple' ? 'Params' : input.type} ${input.name}`);
  return `${entry.name ?? ''}(${args.join(', ')})`;
}

const cell = (value: string | number | undefined): string =>
  String(value ?? '')
    .replace(/\|/g, '\\|')
    .replace(/\n/g, ' ');

const code = (value: string | number | undefined): string => `\`${cell(value)}\``;

/** The header every generated document starts with. The H1 must be line one. */
function header(title: string, spec: Spec, what: string): string {
  return [
    `# ${title}`,
    '',
    `> **Generated — do not edit.** Written by \`${GENERATED_BY}\` from \`${SPEC_PATH}\` ` +
      `(spec version ${spec.specVersion}, updated ${spec.updated}). Change the spec, run \`npm run docs:gen\`, ` +
      'and commit the output. `npm run check:spec` fails when this file is stale.',
    '',
    what,
    '',
  ].join('\n');
}

/**
 * docs/REFERENCE.md — every function, constructor argument, event, address and
 * number, from the spec.
 *
 * A function in the artifact with no entry in the spec (or an entry for a function
 * the artifact no longer has) is a hard error: a reference that silently omits the
 * new call is the failure this page exists to prevent.
 */
export function renderReference(spec: Spec): string {
  const abi = spec.contract.abi ?? [];
  const functions = abi.filter((entry) => entry.type === 'function');
  const events = abi.filter((entry) => entry.type === 'event');
  const described = spec.contract.functions ?? {};
  const names = functions.map((entry) => entry.name ?? '');
  const missing = names.filter((name) => described[name] === undefined);
  const extra = Object.keys(described).filter((name) => !names.includes(name));
  if (missing.length > 0) {
    throw new Error(
      `${SPEC_PATH} describes no function ${missing.join(', ')}: every ABI function needs a summary, its inputs, ` +
        'its reverts and the events it emits',
    );
  }
  if (extra.length > 0) {
    throw new Error(`${SPEC_PATH} describes ${extra.join(', ')} but the artifact has no such function: the ABI changed and the spec did not`);
  }

  const lines = [
    header(
      'API reference — `FlashLiquidator`, addresses and limits',
      spec,
      `The contract on ${spec.chain.name} (chain id ${spec.chain.id}). Every signature below is read from the ` +
        'compiled artifact named in the spec; the descriptions are spec data.',
    ),
  ];

  // Addresses -----------------------------------------------------------------
  lines.push(
    '## Addresses',
    '',
    '| Role | Address | State | Chain | First seen (UTC), or the file that names it | Block |',
    '| --- | --- | --- | --- | --- | --- |',
  );
  for (const entry of Object.values(spec.deployments)) {
    lines.push(
      `| ${cell(entry.label)} | ${code(entry.address)} | ${entry.state} | ${spec.chain.id} | ${entry.at} | ${entry.block} |`,
    );
  }
  for (const [name, entry] of Object.entries(spec.chain.contracts ?? {})) {
    lines.push(`| ${cell(name)} | ${code(entry.address)} | external | ${spec.chain.id} | ${cell(entry.source)} | — |`);
  }
  lines.push('');
  if (spec.chain.addressesNote !== undefined) lines.push(spec.chain.addressesNote, '');

  // Constructor ---------------------------------------------------------------
  const ctor = abi.find((entry) => entry.type === 'constructor');
  if (ctor !== undefined) {
    const detail = spec.contract.constructor;
    if (detail === undefined) throw new Error(`${SPEC_PATH} has no contract.constructor entry`);
    lines.push('## Constructor', '', detail.summary, '');
    lines.push('| Argument | Type | Meaning |', '| --- | --- | --- |');
    for (const input of ctor.inputs ?? []) {
      const meaning = detail.inputs[input.name];
      if (meaning === undefined) throw new Error(`${SPEC_PATH}: constructor argument ${input.name} has no description`);
      lines.push(`| ${code(input.name)} | ${code(input.type)} | ${cell(meaning)} |`);
    }
    lines.push('', `**Reverts:** ${detail.reverts.map((name) => code(name)).join(', ')}`, '');
    if (detail.note !== undefined) lines.push(detail.note, '');
  }

  // Functions -----------------------------------------------------------------
  lines.push('## Functions', '');
  for (const entry of functions) {
    const name = entry.name ?? '';
    const detail = described[name];
    if (detail === undefined) throw new Error(`${SPEC_PATH} has no entry for function ${name}`);
    lines.push(`### ${code(humanSignature(entry))}`, '');
    lines.push(detail.summary, '');
    lines.push(`- Signature: ${code(signatureOf(entry))}`);
    lines.push(`- Mutability: ${entry.stateMutability ?? 'unknown'}`);
    const outputs = entry.outputs ?? [];
    lines.push(`- Returns: ${outputs.length === 0 ? 'nothing' : outputs.map((o) => `${o.type} ${o.name}`.trim()).join(', ')}`);
    lines.push(`- Callable by: ${detail.caller}`, '');
    const inputs = entry.inputs ?? [];
    if (inputs.length > 0) {
      lines.push('| Input | Type | Meaning |', '| --- | --- | --- |');
      inputs.forEach((input, index) => {
        // An unnamed ABI input (a callback's ignored array) still needs a row, so
        // it is labelled by position and described in the spec under that label.
        const label = input.name === '' ? `arg${index}` : input.name;
        const meaning = detail.inputs[label];
        if (meaning === undefined) {
          throw new Error(`${SPEC_PATH}: function ${name} has input "${label}" with no description`);
        }
        const type = input.type === 'tuple' ? `tuple(${(input.components ?? []).map((c) => c.type).join(',')})` : input.type;
        lines.push(`| ${code(label)} | ${code(type)} | ${cell(meaning)} |`);
      });
      lines.push('');
    }
    lines.push(`**Reverts:** ${detail.reverts.length === 0 ? 'none of its own' : detail.reverts.map((n) => code(n)).join(', ')}`);
    if (detail.reverts.length > 0) lines.push('', 'See [ERRORS.md](ERRORS.md) for the cause and the one action that resolves each one.');
    lines.push('', `**Emits:** ${detail.emits.length === 0 ? 'nothing' : detail.emits.map((n) => code(n)).join(', ')}`, '');
  }

  // Events --------------------------------------------------------------------
  lines.push('## Events', '', '| Event | Fires when | Fields |', '| --- | --- | --- |');
  for (const entry of events) {
    const name = entry.name ?? '';
    const detail = (spec.contract.events ?? {})[name];
    if (detail === undefined) throw new Error(`${SPEC_PATH}: event ${name} has no meaning recorded`);
    const fields = (entry.inputs ?? []).map((input) => `${input.name}${input.indexed === true ? ' (indexed)' : ''}`).join(', ');
    lines.push(`| ${code(signatureOf(entry))} | ${cell(detail.when)} | ${cell(fields)} |`);
  }
  lines.push('');

  // Numbers -------------------------------------------------------------------
  lines.push('## Numbers', '', '| What | Value | Where it comes from |', '| --- | --- | --- |');
  for (const [name, entry] of Object.entries(spec.numbers)) {
    const value = Array.isArray(entry.value) ? entry.value.join(', ') : entry.value;
    lines.push(`| ${cell(name)} | ${code(value)}${entry.unit === undefined ? '' : ` ${entry.unit}`} | ${cell(entry.source)} |`);
  }
  lines.push('');
  lines.push('`minProfitBps` above is the value read on chain and recorded in the spec. The keeper reads the');
  lines.push('live value at startup and refuses to run when it differs from `PROFIT_FLOOR_BPS`.');
  lines.push('');

  // Swap paths ----------------------------------------------------------------
  if (spec.swapPaths.length > 0) {
    lines.push('## Allowed swap paths', '', '| Path | Bytes | `keccak256` key | Allowed on chain |', '| --- | --- | --- | --- |');
    for (const entry of spec.swapPaths) {
      lines.push(`| ${cell(entry.label)} | ${code(entry.bytes)} | ${code(entry.hash)} | ${entry.allowed ? 'yes' : 'no'} |`);
    }
    lines.push('', 'The contract reverts `PathNotAllowed` for any path whose hash is not allowed. The keeper builds');
    lines.push('its path from the deepest of the configured fee tiers, so an owner must allow each tier it can');
    lines.push('choose before the keeper uses it.');
    lines.push('');
  }

  // Gaps ----------------------------------------------------------------------
  if (spec.unmeasured.length > 0) {
    lines.push('## Unmeasured', '', 'These are named gaps, not estimates. No number is written for them until one is measured.', '');
    for (const entry of spec.unmeasured) lines.push(`- **${entry.what}** — ${entry.why}`);
    lines.push('');
  }

  lines.push('## How to re-derive this page', '', '```bash');
  lines.push('npm run compile:contract   # writes the artifact the ABI is read from');
  lines.push('npm run docs:gen           # rewrites this page and docs/ERRORS.md');
  lines.push('npm run check:spec         # fails when either page, the ABI or an address has drifted');
  lines.push('```', '');
  return lines.join('\n');
}

/** docs/ERRORS.md — every revert reason with its cause and the one action that fixes it. */
export function renderErrors(spec: Spec): string {
  const inAbi = (spec.contract.abi ?? []).filter((entry) => entry.type === 'error').map((entry) => entry.name ?? '');
  const described = spec.errors ?? [];
  const describedNames = described.map((entry) => entry.name);
  const missing = inAbi.filter((name) => !describedNames.includes(name));
  const extra = describedNames.filter((name) => !inAbi.includes(name));
  if (missing.length > 0) {
    throw new Error(`${SPEC_PATH} has no cause or fix for ${missing.join(', ')}: every error in the ABI must be listed`);
  }
  if (extra.length > 0) {
    throw new Error(`${SPEC_PATH} describes error ${extra.join(', ')} which the artifact does not define`);
  }

  const lines = [
    header(
      'Errors — every revert reason, its cause and the fix',
      spec,
      'Read this before a failed run. Each entry names the error exactly as the contract raises it, the ' +
        "condition that raises it, and the one action that resolves it. Reverts raised inside Aave, Uniswap " +
        "or Balancer are not listed: they are the protocol's, and they keep the protocol's own message.",
    ),
    '| Error | Raised when | Fix |',
    '| --- | --- | --- |',
  ];
  for (const entry of described) {
    lines.push(`| ${code(entry.signature)} | ${cell(entry.cause)} | ${cell(entry.fix)} |`);
  }
  lines.push('');
  lines.push('## Reading a revert', '');
  lines.push('A 4-byte selector in the transaction error data is the first four bytes of `keccak256` of the');
  lines.push('signature column above. `npm run preflight` and `src/readiness.ts` decode the selectors this');
  lines.push('contract raises, so a refusal is reported by name instead of as an opaque error.');
  lines.push('');
  return lines.join('\n');
}

/** Every address literal a document may name, lowercased. */
export function knownAddresses(spec: Spec): Set<string> {
  const set = new Set<string>();
  for (const entry of Object.values(spec.deployments)) {
    set.add(entry.address.toLowerCase());
    // The owner and operator are part of the deployment record: a doc that names
    // them is quoting the spec, not inventing an address.
    set.add(entry.owner.toLowerCase());
    set.add(entry.operator.toLowerCase());
  }
  for (const entry of Object.values(spec.chain.contracts ?? {})) set.add(entry.address.toLowerCase());
  for (const entry of spec.swapPaths) set.add(entry.bytes.toLowerCase());
  for (const entry of spec.docAddresses ?? []) set.add(entry.address.toLowerCase());
  return set;
}

export function renderAll(spec: Spec): Map<string, string> {
  return new Map([
    [REFERENCE_PATH, renderReference(spec)],
    [ERRORS_PATH, renderErrors(spec)],
  ]);
}

/** Every document the address and claim rules read. */
export function documents(root = '.'): DocText[] {
  const files = [
    'README.md',
    'AGENTS.md',
    ...readdirSync(join(root, 'docs'))
      .filter((name) => name.endsWith('.md'))
      .map((name) => `docs/${name}`),
  ];
  return files
    .filter((file) => existsSync(join(root, file)))
    .map((file) => ({ file, text: readFileSync(join(root, file), 'utf8') }));
}

export function specDigest(raw: string): string {
  return createHash('sha256').update(raw).digest('hex');
}

/** Rule 1: the spec's ABI is the artifact's ABI, entry for entry. */
export function checkAbi(spec: Spec, artifact: AbiEntry[]): string[] {
  const shape = (entry: AbiEntry): string =>
    JSON.stringify({ type: entry.type, name: entry.name ?? null, inputs: entry.inputs ?? [] });
  const fromSpec = (spec.contract.abi ?? []).map(shape);
  const fromArtifact = normalizeAbi(artifact).map(shape);
  if (fromSpec.length !== fromArtifact.length) {
    return [
      `spec ABI has ${fromSpec.length} entries, the artifact has ${fromArtifact.length} — ` +
        'run `npm run docs:gen -- --refresh`',
    ];
  }
  const known = new Set(fromArtifact);
  return fromSpec.filter((entry) => !known.has(entry)).map((entry) => `spec ABI entry is not in the artifact: ${entry}`);
}

/** Rule 2: each generated page equals what the generator writes today. */
export function checkFresh(spec: Spec, onDisk: Record<string, string | undefined>): string[] {
  const problems: string[] = [];
  for (const [file, expected] of renderAll(spec)) {
    const actual = onDisk[file];
    if (actual === undefined) problems.push(`${file} is missing — run \`npm run docs:gen\``);
    else if (actual !== expected) problems.push(`${file} is stale — run \`npm run docs:gen\` and commit the result`);
  }
  return problems;
}

/** Rule 3: no document names an address the spec does not know. */
export function checkAddresses(spec: Spec, docs: DocText[]): string[] {
  const known = knownAddresses(spec);
  const problems: string[] = [];
  for (const { file, text } of docs) {
    text.split('\n').forEach((line, index) => {
      for (const match of line.matchAll(/\b0x[0-9a-fA-F]{40}\b/g)) {
        const found = match[0];
        if (!known.has(found.toLowerCase())) {
          problems.push(`${file}:${index + 1} names ${found}, which is not in ${SPEC_PATH} — add it there or fix the doc`);
        }
      }
    });
  }
  return problems;
}

/** Rule 4: every recorded claim still reads the way the spec says it does. */
export function checkClaims(spec: Spec, docs: DocText[]): string[] {
  const problems: string[] = [];
  const byFile = new Map(docs.map((doc) => [doc.file, doc.text]));
  for (const claim of spec.docClaims) {
    const text = byFile.get(claim.file);
    if (text === undefined) {
      problems.push(`docClaims names ${claim.file}, which does not exist`);
      continue;
    }
    const expected = claim.contains.replace(/\{\{([^}]+)\}\}/g, (_all: string, token: string) => {
      const value = token
        .trim()
        .split('.')
        .reduce<unknown>(
          (node, part) => (node === null || node === undefined ? undefined : (node as Record<string, unknown>)[part]),
          spec,
        );
      if (value === undefined || value === null) {
        throw new Error(`docClaims for ${claim.file} uses {{${token}}}, which the spec does not define`);
      }
      return String(value);
    });
    if (!text.includes(expected)) {
      problems.push(`${claim.file} no longer contains "${expected}" (claimed by docClaims) — the doc or the spec drifted`);
    }
  }
  return problems;
}

/** Rule 5: the newest changelog entry records this spec's version and digest. */
export function checkChangelog(spec: Spec, raw: string, changelog: string): string[] {
  const problems: string[] = [];
  const lines = changelog.split('\n');
  const start = lines.findIndex((line) => /^##\s/.test(line));
  if (start < 0) {
    problems.push(`${CHANGELOG_PATH} has no entry — a spec change needs a dated entry`);
    return problems;
  }
  const next = lines.findIndex((line, index) => index > start && /^##\s/.test(line));
  const entry = lines.slice(start, next < 0 ? lines.length : next).join('\n');

  const version = /spec-version:\s*(\d+)/.exec(entry);
  if (version === null || Number(version[1]) !== spec.specVersion) {
    problems.push(
      `the newest ${CHANGELOG_PATH} entry does not record \`spec-version: ${spec.specVersion}\` — add it to the entry for this change`,
    );
  }
  const digest = /spec-sha256:\s*([0-9a-f]{64})/.exec(entry);
  const recorded = digest?.[1] ?? '';
  const actual = specDigest(raw);
  if (digest === null) {
    problems.push(`the newest ${CHANGELOG_PATH} entry has no \`spec-sha256:\` line — add \`spec-sha256: ${actual}\``);
  } else if (recorded !== actual) {
    problems.push(
      `${CHANGELOG_PATH} records spec-sha256 ${recorded.slice(0, 12)}… but the spec hashes to ` +
        `${actual.slice(0, 12)}… — the spec changed without a new entry, or the entry was not updated`,
    );
  }
  if (!/^##\s+\d{4}-\d{2}-\d{2}/m.test(entry)) {
    problems.push(`the newest ${CHANGELOG_PATH} entry has no ISO date (## YYYY-MM-DD …)`);
  }
  return problems;
}
