/**
 * The drift gate: the spec, the artifact, the generated docs and the changelog agree.
 *
 *   npm run check:spec
 *
 * Five rules, all offline and all in `src/spec.ts`:
 *
 *   1. abi        the ABI in the spec is the ABI the compiler emitted.
 *   2. generated  docs/REFERENCE.md and docs/ERRORS.md are what the generator writes.
 *   3. addresses  every 0x address a document names is in the spec.
 *   4. claims     each claim recorded in `docClaims` still reads as the spec says.
 *   5. changelog  the newest entry records this spec's version and sha256.
 *
 * No network call, no dependency, no write. The chain proof that a live address
 * holds the code in the spec is `npm run verify:contract`, which needs an RPC, so
 * it is not part of this gate.
 */
import { existsSync, readFileSync } from 'node:fs';
import {
  CHANGELOG_PATH,
  ERRORS_PATH,
  REFERENCE_PATH,
  ROUTER_ARTIFACT_PATH,
  artifactAbi,
  checkAbi,
  checkAddresses,
  checkChangelog,
  checkClaims,
  checkFresh,
  checkProviders,
  checkRecordedClaims,
  checkRouterErrors,
  documents,
  readSpec,
  type AbiEntry,
} from '../src/spec.js';

/** Runs every rule and reports. Kept in a function so a missing build can return, not exit. */
function main(): void {
  const { raw, spec } = readSpec('.');

  let artifact: AbiEntry[];
  try {
    artifact = artifactAbi('.');
  } catch (err) {
    // There is nothing to compare, and reporting "0 problems" here would say the
    // docs are true when they were never checked. The exit code says "not checked".
    console.error(`spec-check: ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
    return;
  }

  let routerAbi: AbiEntry[];
  try {
    if (!existsSync(ROUTER_ARTIFACT_PATH)) throw new Error(`${ROUTER_ARTIFACT_PATH} is missing: run \`npm run compile:contract\``);
    routerAbi = JSON.parse(readFileSync(ROUTER_ARTIFACT_PATH, 'utf8')) as AbiEntry[];
  } catch (err) {
    console.error(`spec-check: ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
    return;
  }

  const onDisk: Record<string, string | undefined> = {};
  for (const file of [REFERENCE_PATH, ERRORS_PATH]) {
    onDisk[file] = existsSync(file) ? readFileSync(file, 'utf8') : undefined;
  }

  const docs = documents('.');
  let problems: string[];
  try {
    problems = [
      ...checkAbi(spec, artifact),
      ...checkProviders(spec),
      ...checkRouterErrors(spec, routerAbi),
      ...checkRecordedClaims(spec),
      ...checkFresh(spec, onDisk),
      ...checkAddresses(spec, docs),
      ...checkClaims(spec, docs),
      ...checkChangelog(spec, raw, readFileSync(CHANGELOG_PATH, 'utf8')),
    ];
  } catch (err) {
    // A spec the generator cannot render has drifted, and a stack trace is not a
    // report: name the page that cannot be written and fail.
    console.error(`spec-check: the spec cannot be rendered into its pages: ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
    return;
  }

  if (problems.length > 0) {
    console.error(`\n${problems.length} spec drift problem(s):`);
    for (const problem of problems) console.error(`- ${problem}`);
    process.exitCode = 1;
    return;
  }

  const functions = Object.keys(spec.contract.functions).length;
  const deployments = Object.keys(spec.deployments).length;
  const providers = spec.providers ?? [];
  const onBase = providers.filter((row) => row.base.address !== undefined).length;
  console.log(
    `spec OK: ABI matches the artifact (${artifact.length} entries), ${functions} functions and ` +
      `${spec.errors.length} errors documented, ${deployments} deployments, ${spec.docClaims.length} doc claims, ` +
      `${providers.length} providers (${onBase} on Base, ${providers.length - onBase} not), ` +
      `${(spec.providerErrors ?? []).length} executor errors, ${(spec.recordedClaims ?? []).length} recorded claims, ` +
      `changelog at spec-version ${spec.specVersion}`,
  );
}

main();
