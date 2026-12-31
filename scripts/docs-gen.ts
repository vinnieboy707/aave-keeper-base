// PURPOSE: Operator script that runs docs gen for aave-keeper-base.
/**
 * Generates the API reference and the error list from the one spec file.
 *
 *   npm run docs:gen              rewrite docs/REFERENCE.md and docs/ERRORS.md
 *   npm run docs:gen -- --refresh take the ABI from the compiled artifact first
 *   npm run docs:gen -- --check   write nothing; exit 1 when an output is stale
 *
 * The rendering and the drift rules live in `src/spec.ts`, where the tests can
 * reach them. This file is only the command line: refresh the ABI, render, write.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { ARTIFACT_PATH, SPEC_PATH, artifactAbi, readSpec, renderAll, type Spec } from '../src/spec.js';

const refresh = process.argv.includes('--refresh');
const check = process.argv.includes('--check');

if (refresh) {
  const abi = artifactAbi('.');
  const { spec } = readSpec('.');
  const next: Spec = { ...spec, contract: { ...spec.contract, abi } };
  writeFileSync(SPEC_PATH, `${JSON.stringify(next, null, 2)}\n`);
  console.log(`refreshed the ABI in ${SPEC_PATH} from ${ARTIFACT_PATH}`);
}

const { spec } = readSpec('.');
const rendered = renderAll(spec);
let stale = 0;

for (const [file, text] of rendered) {
  const current = existsSync(file) ? readFileSync(file, 'utf8') : undefined;
  if (current === text) {
    if (!check) console.log(`${file} is current`);
    continue;
  }
  stale += 1;
  if (check) {
    console.error(`${file} is stale — run \`npm run docs:gen\` and commit the result`);
    continue;
  }
  writeFileSync(file, text);
  console.log(`wrote ${file} (${text.split('\n').length} lines)`);
}

if (check && stale > 0) process.exitCode = 1;
