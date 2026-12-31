#!/usr/bin/env node
// PURPOSE: Operator script that runs gate 100 for aave-keeper-base.
/**
 * The 100/100 mainnet and safety gate.
 *
 *   npm run gate:100
 *   node scripts/gate-100.mjs
 *
 * Reports twelve local gate lines as PASS or FAIL with the exact value, source
 * and UTC and PT read time: chain id, contract code, owner address, operator address,
 * signer env check, operator balance against 0.005 ETH with exact wei
 * shortfall, readiness 40-check count with failing row names, full verify exit
 * code, strict problems count, proof header count against proof row count,
 * webhook env pair and the docs rollback section.
 *
 * The readiness line runs the existing scripts/preflight.ts, which may read a
 * loaded signer in memory. The full verify line runs `npm run verify`, which
 * writes build and test artifacts. The gate sends nothing on chain. A missing
 * optional env value prints NOT LOADED and is not a failure. Any failed read
 * prints FAILED with the reason and the gate exits non-zero. When full verify
 * fails, its line prints the first error line from the verify output.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  FINISH_CHAIN_ID,
  FINISH_CONTRACT,
  FINISH_OPERATOR,
  FINISH_OWNER,
  mainnetPreflightEnv,
} from '../src/finish-plan.mjs';
import {
  addressMatch,
  operatorBalanceStatus,
  parseProofCounts,
  parseStrictProblems,
  proofWordToNumber,
  signerStatus,
  summarizeGate,
  verifyFailureReason,
  webhookStatus,
} from '../src/gate-100-core.mjs';
import {
  displayRpcUrl,
  formatWhen,
  parseReadinessSummary,
  readQuantity,
  readRole,
  resolveRpcUrl,
  rpc,
} from './mainnet-status.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const NPM = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const LABEL_WIDTH = 21;

function reasonOf(error) {
  const text = error instanceof Error ? error.message : String(error);
  return text.split(/\r?\n/)[0] ?? text;
}

async function readCode(url) {
  const call = await rpc(url, 'eth_getCode', [FINISH_CONTRACT, 'latest']);
  if (!call.ok) return call;
  try {
    const hex = typeof call.result === 'string' ? call.result : '';
    if (!/^0x[0-9a-fA-F]*$/.test(hex)) throw new Error('eth_getCode returned invalid hex');
    const bytes = Math.max(0, (hex.length - 2) / 2);
    return { ok: true, value: bytes, readAt: call.readAt };
  } catch (error) {
    return { ok: false, error: reasonOf(error), readAt: call.readAt };
  }
}

function spawnOutput(command, args, timeoutMs, env = process.env) {
  const result = spawnSync(command, args, {
    cwd: ROOT,
    env,
    encoding: 'utf8',
    timeout: timeoutMs,
    maxBuffer: 64 * 1024 * 1024,
  });
  return {
    status: result.status,
    signal: result.signal,
    errorMessage: result.error === undefined ? undefined : reasonOf(result.error),
    output: `${result.stdout ?? ''}${result.stderr ?? ''}`,
  };
}

function runPreflight(rpcUrl) {
  const env = mainnetPreflightEnv(process.env, rpcUrl);
  return spawnOutput(process.execPath, ['--import', 'tsx', 'scripts/preflight.ts'], 120_000, env);
}

function readText(file) {
  try {
    return { ok: true, text: readFileSync(join(ROOT, file), 'utf8') };
  } catch (error) {
    return { ok: false, error: `${file}: ${reasonOf(error)}` };
  }
}

async function main() {
  let rpcUrl;
  try {
    rpcUrl = resolveRpcUrl(process.env);
  } catch (error) {
    console.error(`gate-100: FAILED — ${reasonOf(error)}`);
    process.exitCode = 1;
    return;
  }
  const source = displayRpcUrl(rpcUrl);
  const lines = [];
  const add = (ok, label, value, lineSource, readAt = new Date()) => {
    lines.push({ status: ok ? 'PASS' : 'FAIL', label, value, source: lineSource, readAt });
  };

  const [chainIdRead, codeRead, ownerRole, operatorRole, operatorBalanceRead] = await Promise.all([
    readQuantity(rpcUrl, 'eth_chainId', [], 'eth_chainId'),
    readCode(rpcUrl),
    readRole(rpcUrl, 'owner'),
    readRole(rpcUrl, 'operator'),
    readQuantity(rpcUrl, 'eth_getBalance', [FINISH_OPERATOR, 'latest'], 'operator balance'),
  ]);

  if (chainIdRead.ok) {
    const chainId = Number(chainIdRead.value);
    if (chainId === FINISH_CHAIN_ID) {
      add(true, 'chain id', `${chainId} (Ethereum mainnet)`, source, chainIdRead.readAt);
    } else {
      add(
        false,
        'chain id',
        `FAILED — RPC chain id is ${chainId}, expected ${FINISH_CHAIN_ID} (Ethereum mainnet)`,
        source,
        chainIdRead.readAt,
      );
    }
  } else {
    add(false, 'chain id', `FAILED — ${chainIdRead.error}`, source, chainIdRead.readAt);
  }

  if (codeRead.ok) {
    if (codeRead.value > 0) {
      add(true, 'contract code', `${codeRead.value} bytes at ${FINISH_CONTRACT}`, source, codeRead.readAt);
    } else {
      add(false, 'contract code', `FAILED — 0 bytes of code at ${FINISH_CONTRACT}`, source, codeRead.readAt);
    }
  } else {
    add(false, 'contract code', `FAILED — ${codeRead.error}`, source, codeRead.readAt);
  }

  if (ownerRole.ok) {
    const check = addressMatch(ownerRole.value, FINISH_OWNER, process.env.OWNER_WALLET || process.env.OWNER_ADDRESS);
    add(check.ok, 'owner address', check.value, `${source} owner()`, ownerRole.readAt);
  } else {
    add(false, 'owner address', `FAILED — ${ownerRole.error}`, `${source} owner()`, ownerRole.readAt);
  }

  if (operatorRole.ok) {
    const check = addressMatch(operatorRole.value, FINISH_OPERATOR, process.env.OPERATOR_ADDRESS);
    add(check.ok, 'operator address', check.value, `${source} operator()`, operatorRole.readAt);
  } else {
    add(false, 'operator address', `FAILED — ${operatorRole.error}`, `${source} operator()`, operatorRole.readAt);
  }

  const signerCheck = signerStatus(process.env, operatorRole.ok ? operatorRole.value : undefined);
  add(
    signerCheck.ok,
    'signer check',
    signerCheck.value,
    'process env (SIGNER_ADDRESS, OPERATOR_ADDRESS)',
    new Date(),
  );

  if (operatorBalanceRead.ok) {
    const check = operatorBalanceStatus(operatorBalanceRead.value);
    add(
      check.ok,
      'operator balance',
      check.value,
      `${source} eth_getBalance at ${FINISH_OPERATOR}`,
      operatorBalanceRead.readAt,
    );
  } else {
    add(
      false,
      'operator balance',
      `FAILED — ${operatorBalanceRead.error}`,
      `${source} eth_getBalance at ${FINISH_OPERATOR}`,
      operatorBalanceRead.readAt,
    );
  }

  const coreReadFailed = [chainIdRead, codeRead, ownerRole, operatorRole, operatorBalanceRead].some((read) => !read.ok);
  const readinessSource = `${source} via scripts/preflight.ts`;
  if (coreReadFailed) {
    const first = [chainIdRead, codeRead, ownerRole, operatorRole, operatorBalanceRead].find((read) => !read.ok);
    add(
      false,
      'readiness 40-check',
      `FAILED — not run because a chain read failed (${first?.error ?? 'unknown error'})`,
      readinessSource,
      new Date(),
    );
  } else {
    const preflight = runPreflight(rpcUrl);
    const readAt = new Date();
    if (preflight.errorMessage !== undefined) {
      add(
        false,
        'readiness 40-check',
        `FAILED — scripts/preflight.ts could not run: ${preflight.errorMessage}`,
        readinessSource,
        readAt,
      );
    } else {
      const summary = parseReadinessSummary(preflight.output);
      if (summary.state === 'UNKNOWN') {
        add(
          false,
          'readiness 40-check',
          `FAILED — no READINESS line from scripts/preflight.ts (exit ${preflight.status ?? 'null'})`,
          readinessSource,
          readAt,
        );
      } else {
        const ok =
          summary.state === 'PASS' &&
          summary.passed === 40 &&
          summary.total === 40 &&
          summary.skipped === 0 &&
          summary.failed.length === 0;
        const names = summary.failed.length === 0 ? 'none' : summary.failed.join(', ');
        add(
          ok,
          'readiness 40-check',
          `${summary.state} ${summary.passed}/${summary.total}` +
            `${summary.skipped > 0 ? `, skipped ${summary.skipped}` : ''} — failing rows: ${names}`,
          readinessSource,
          readAt,
        );
      }
    }
  }

  const verify = spawnOutput(NPM, ['run', '-s', 'verify'], 600_000);
  const verifyAt = new Date();
  if (verify.errorMessage !== undefined) {
    add(false, 'full verify', `FAILED — npm run verify could not run: ${verify.errorMessage}`, 'npm run verify', verifyAt);
  } else if (verify.status === null) {
    add(
      false,
      'full verify',
      `FAILED — npm run verify exited on signal ${verify.signal ?? 'unknown'}`,
      'npm run verify',
      verifyAt,
    );
  } else if (verify.status === 0) {
    add(true, 'full verify', 'exit code 0', 'npm run verify', verifyAt);
  } else {
    const reason = verifyFailureReason(verify.output);
    add(
      false,
      'full verify',
      `exit code ${verify.status} — ${reason} (first error line from npm run verify output)`,
      'npm run verify',
      verifyAt,
    );
  }

  const strict = spawnOutput(process.execPath, [join(ROOT, 'scripts', 'strict-check.mjs')], 120_000);
  const strictAt = new Date();
  if (strict.errorMessage !== undefined) {
    add(
      false,
      'strict problems',
      `FAILED — strict check could not run: ${strict.errorMessage}`,
      'scripts/strict-check.mjs (npm run check:strict)',
      strictAt,
    );
  } else {
    const parsed = parseStrictProblems(strict.output);
    if (parsed.problems === undefined) {
      const tail = strict.output.trim().split(/\r?\n/).slice(-1)[0] ?? '';
      add(
        false,
        'strict problems',
        `FAILED — could not read strict problems count (exit ${strict.status ?? 'null'})${tail === '' ? '' : `: ${tail}`}`,
        'scripts/strict-check.mjs (npm run check:strict)',
        strictAt,
      );
    } else {
      add(
        parsed.problems === 0 && strict.status === 0,
        'strict problems',
        `${parsed.problems} problems (${parsed.reason}; exit code ${strict.status ?? 'null'})`,
        'scripts/strict-check.mjs (npm run check:strict)',
        strictAt,
      );
    }
  }

  const proofRead = readText('docs/TEST-RED-PROOFS.md');
  const indexRead = readText('docs/INDEX.md');
  const proofAt = new Date();
  if (!proofRead.ok) {
    add(false, 'proof count', `FAILED — ${proofRead.error}`, 'docs/TEST-RED-PROOFS.md', proofAt);
  } else {
    const counts = parseProofCounts(proofRead.text);
    if (counts.stated === undefined) {
      add(false, 'proof count', `FAILED — ${counts.reason}`, 'docs/TEST-RED-PROOFS.md', proofAt);
    } else {
      let indexOk = false;
      let indexNote = '';
      if (!indexRead.ok) {
        indexNote = `index read FAILED: ${indexRead.error}`;
      } else {
        const indexLine = indexRead.text
          .split(/\r?\n/)
          .find((line) => line.includes('TEST-RED-PROOFS.md') && line.includes('guard proofs'));
        const indexWord = /([A-Za-z0-9]+(?:[- ][A-Za-z0-9]+){0,3}) guard proofs/.exec(indexLine ?? '')?.[1] ?? '';
        const indexNumber = proofWordToNumber(indexWord);
        if (indexNumber === undefined) {
          indexNote = 'index count missing or unreadable';
        } else {
          indexOk = indexNumber === counts.rows;
          indexNote = `index says ${indexNumber}`;
        }
      }
      const ok = counts.matches && indexOk;
      const value =
        `${counts.statedWord} = ${counts.stated} header, ${counts.rows} rows` +
        `${counts.matches ? '' : ` — FAILED — ${counts.reason}`}` +
        `${indexOk ? `; ${indexNote}` : ` — FAILED — ${indexNote}`}`;
      add(ok, 'proof count', value, 'docs/TEST-RED-PROOFS.md and docs/INDEX.md', proofAt);
    }
  }

  const hook = webhookStatus(process.env);
  add(
    hook.ok,
    'webhook env pair',
    hook.value,
    'process env (KEEPER_WEBHOOK_URL, KEEPER_WEBHOOK_TOKEN)',
    new Date(),
  );

  const deployRead = readText('docs/MAINNET-DEPLOY.md');
  const policyRead = readText('docs/POLICY.md');
  const rollbackAt = new Date();
  if (!deployRead.ok) {
    add(false, 'rollback section', `FAILED — ${deployRead.error}`, 'docs/MAINNET-DEPLOY.md and docs/POLICY.md', rollbackAt);
  } else if (!policyRead.ok) {
    add(false, 'rollback section', `FAILED — ${policyRead.error}`, 'docs/MAINNET-DEPLOY.md and docs/POLICY.md', rollbackAt);
  } else {
    const hasSection = /^##\s+Rollback\b/m.test(deployRead.text);
    const hasPolicy = /^\s*Rollback:/m.test(policyRead.text);
    const ok = hasSection && hasPolicy;
    const missing = [
      hasSection ? null : 'docs/MAINNET-DEPLOY.md ## Rollback',
      hasPolicy ? null : 'docs/POLICY.md Rollback: lines',
    ]
      .filter((item) => item !== null)
      .join(' and ');
    add(
      ok,
      'rollback section',
      ok
        ? 'present (docs/MAINNET-DEPLOY.md ## Rollback and docs/POLICY.md Rollback: lines)'
        : `FAILED — missing ${missing}`,
      'docs/MAINNET-DEPLOY.md and docs/POLICY.md',
      rollbackAt,
    );
  }

  console.log(
    '100/100 gate: sends nothing on chain. It runs the full verify suite (which writes build and test artifacts) and runs scripts/preflight.ts (which may read a loaded signer in memory). Every line prints its exact value, source, UTC read time and Pacific time.',
  );
  for (const line of lines) {
    console.log(
      `${line.status}  ${line.label.padEnd(LABEL_WIDTH)}: ${line.value} — source ${line.source} — read ${formatWhen(line.readAt)}`,
    );
  }
  const summary = summarizeGate(lines);
  console.log(`SUMMARY: PASS ${summary.pass} FAIL ${summary.fail} of ${summary.total} lines`);
  if (summary.exitCode !== 0) process.exitCode = summary.exitCode;
}

const invokedDirectly =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedDirectly) {
  main().catch((error) => {
    console.error(`gate-100: FAILED — ${reasonOf(error)}`);
    process.exitCode = 1;
  });
}
