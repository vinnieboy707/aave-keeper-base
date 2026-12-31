// PURPOSE: Test file that checks gate 100.test for aave-keeper-base.
/**
 * The 100/100 gate command.
 *
 * Pins the pure gate rules (strict count, proof count, webhook pair, signer
 * check, address match, operator balance, summary), the documented one-line
 * command, the read-only source guard, and a real CLI run against a failing
 * fake RPC that prints FAILED and exits non-zero without ever printing zero.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import { FINISH_OPERATOR, FINISH_OWNER, FINISH_TARGET_WEI } from '../src/finish-plan.mjs';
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
  type GateLine,
} from '../src/gate-100-core.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const READ_METHODS = new Set(['eth_chainId', 'eth_getCode', 'eth_call', 'eth_getBalance']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

interface FakeRpc {
  url: string;
  methods: string[];
  close: () => Promise<void>;
}

async function startFailingRpc(message: string): Promise<FakeRpc> {
  const methods: string[] = [];
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk: Buffer | string) => {
      body += chunk.toString();
    });
    req.on('end', () => {
      let payload: unknown;
      try {
        payload = JSON.parse(body) as unknown;
      } catch {
        res.writeHead(400, { 'content-type': 'application/json' });
        res.end('{"jsonrpc":"2.0","id":null,"error":{"code":-32700,"message":"parse error"}}');
        return;
      }
      const request = isRecord(payload) ? payload : {};
      const id = request.id ?? null;
      const method = typeof request.method === 'string' ? request.method : '';
      methods.push(method);
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ jsonrpc: '2.0', id, error: { code: -32000, message } }));
    });
  });
  await new Promise<void>((resolveListen) => server.listen(0, '127.0.0.1', resolveListen));
  const address = server.address();
  assert.ok(address !== null && typeof address !== 'string', 'the fake RPC must have a local port');
  return {
    url: `http://127.0.0.1:${address.port}`,
    methods,
    close: () => new Promise<void>((resolveClose) => server.close(() => resolveClose())),
  };
}

function runGate(env: NodeJS.ProcessEnv): Promise<{ status: number | null; output: string }> {
  return new Promise((resolveRun) => {
    const child = spawn(process.execPath, ['scripts/gate-100.mjs'], { cwd: ROOT, env });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => child.kill('SIGKILL'), 300_000);
    child.stdout.on('data', (chunk: Buffer | string) => {
      stdout += chunk.toString();
    });
    child.stderr.on('data', (chunk: Buffer | string) => {
      stderr += chunk.toString();
    });
    child.on('error', (error) => {
      clearTimeout(timer);
      resolveRun({ status: null, output: `${stdout}${stderr}${error.message}` });
    });
    child.on('close', (status) => {
      clearTimeout(timer);
      resolveRun({ status, output: `${stdout}${stderr}` });
    });
  });
}

describe('gate-100 core rules', () => {
  it('reads strict problems without treating an unreadable output as zero', () => {
    assert.deepEqual(parseStrictProblems('strict OK: 183 files, 0 violations'), { problems: 0, reason: 'strict OK' });
    assert.deepEqual(parseStrictProblems('\n3 strict-mode violation(s):\n- a\n- b\n- c'), {
      problems: 3,
      reason: '3 strict-mode violation(s)',
    });
    const unknown = parseStrictProblems('something unexpected');
    assert.equal(unknown.problems, undefined);
    assert.match(unknown.reason, /no strict OK line/);
  });

  it('reads the proof header count and compares it with the proof row count', () => {
    const rows = Array.from({ length: 80 }, (_, index) => `| guard ${index} | break | red | green |`).join('\n');
    const good = `# Test red proofs\n\nEighty guard proofs, recorded on 17 December 2026.\n\n| Guard | Break | Red test output | Green rerun |\n| --- | --- | --- | --- |\n${rows}\n`;
    const parsed = parseProofCounts(good);
    assert.equal(parsed.stated, 80);
    assert.equal(parsed.rows, 80);
    assert.equal(parsed.matches, true);
    assert.equal(proofWordToNumber('Eighty-three'), 83);
    assert.equal(proofWordToNumber('Twenty-one'), 21);
    assert.equal(proofWordToNumber('One hundred'), 100);
    assert.equal(proofWordToNumber('one hundred'), 100);
    assert.equal(proofWordToNumber('One hundred one'), 101);
    assert.equal(proofWordToNumber('one hundred one'), 101);
    assert.equal(proofWordToNumber('12'), 12);
    assert.equal(proofWordToNumber('many'), undefined);

    const hundredRows = Array.from({ length: 100 }, (_, index) => `| guard ${index} | break | red | green |`).join('\n');
    const hundred = parseProofCounts(`# Test red proofs\n\nOne hundred guard proofs, recorded on 18 December 2026.\n\n| Guard | Break | Red test output | Green rerun |\n| --- | --- | --- | --- |\n${hundredRows}\n`);
    assert.equal(hundred.stated, 100);
    assert.equal(hundred.rows, 100);
    assert.equal(hundred.matches, true, hundred.reason);

    const hundredOneRows = Array.from({ length: 101 }, (_, index) => `| guard ${index} | break | red | green |`).join('\n');
    const hundredOne = parseProofCounts(`# Test red proofs\n\nOne hundred one guard proofs, recorded on 18 December 2026.\n\n| Guard | Break | Red test output | Green rerun |\n| --- | --- | --- | --- |\n${hundredOneRows}\n`);
    assert.equal(hundredOne.stated, 101);
    assert.equal(hundredOne.rows, 101);
    assert.equal(hundredOne.matches, true, hundredOne.reason);

    const bad = good.replace('Eighty guard proofs', 'Eighty-one guard proofs');
    const mismatch = parseProofCounts(bad);
    assert.equal(mismatch.stated, 81);
    assert.equal(mismatch.rows, 80);
    assert.equal(mismatch.matches, false);
    assert.match(mismatch.reason, /header says 81 but the table has 80 rows/);

    const unreadable = parseProofCounts(good.replace('Eighty guard proofs', 'Many guard proofs'));
    assert.equal(unreadable.stated, undefined);
    assert.equal(unreadable.matches, false);

    const actual = parseProofCounts(readFileSync(join(ROOT, 'docs', 'TEST-RED-PROOFS.md'), 'utf8'));
    assert.equal(actual.matches, true, actual.reason);
  });

  it('checks the webhook env pair and never prints a token value', () => {
    const missing = webhookStatus({});
    assert.equal(missing.ok, true);
    assert.match(missing.value, /NOT LOADED/);
    const secret = 'relay-token-secret-12345';
    const present = webhookStatus({
      KEEPER_WEBHOOK_URL: 'https://example.invalid/keeper',
      KEEPER_WEBHOOK_TOKEN: secret,
    });
    assert.equal(present.ok, true);
    assert.match(present.value, /present/);
    assert.equal(present.value.includes(secret), false, 'the webhook token must never be printed');
    const partial = webhookStatus({ KEEPER_WEBHOOK_URL: 'https://example.invalid/keeper' });
    assert.equal(partial.ok, false);
    assert.match(partial.value, /FAILED — webhook env pair incomplete/);
    assert.match(partial.value, /KEEPER_WEBHOOK_TOKEN set: no/);
    const tokenOnly = webhookStatus({ KEEPER_WEBHOOK_TOKEN: secret });
    assert.equal(tokenOnly.ok, false);
    assert.equal(tokenOnly.value.includes(secret), false);
  });

  it('checks the signer env address and reports NOT LOADED when unset', () => {
    const unloaded = signerStatus({}, FINISH_OPERATOR);
    assert.equal(unloaded.ok, true);
    assert.match(unloaded.value, /NOT LOADED/);
    const match = signerStatus({ SIGNER_ADDRESS: FINISH_OPERATOR }, FINISH_OPERATOR);
    assert.equal(match.ok, true);
    assert.match(match.value, /matches on-chain operator/);
    const mismatch = signerStatus({ OPERATOR_ADDRESS: FINISH_OWNER }, FINISH_OPERATOR);
    assert.equal(mismatch.ok, false);
    assert.match(mismatch.value, /FAILED — env signer .* does not match on-chain operator/);
    const badAddress = signerStatus({ SIGNER_ADDRESS: 'not-an-address' }, FINISH_OPERATOR);
    assert.equal(badAddress.ok, false);
    const conflict = signerStatus(
      { SIGNER_ADDRESS: FINISH_OPERATOR, OPERATOR_ADDRESS: FINISH_OWNER },
      FINISH_OPERATOR,
    );
    assert.equal(conflict.ok, false);
    assert.match(conflict.value, /disagree/);
    const noChain = signerStatus({ SIGNER_ADDRESS: FINISH_OPERATOR }, undefined);
    assert.equal(noChain.ok, false);
    assert.match(noChain.value, /on-chain operator address was not read/);
  });

  it('matches owner and operator addresses against expected and env addresses', () => {
    const ok = addressMatch(FINISH_OWNER, FINISH_OWNER, undefined);
    assert.equal(ok.ok, true);
    assert.match(ok.value, /matches expected/);
    const envOk = addressMatch(FINISH_OWNER, FINISH_OWNER, FINISH_OWNER.toLowerCase());
    assert.equal(envOk.ok, true);
    assert.match(envOk.value, /and env address/);
    const wrong = addressMatch(FINISH_OPERATOR, FINISH_OWNER, undefined);
    assert.equal(wrong.ok, false);
    assert.match(wrong.value, /FAILED — on-chain address/);
    const envWrong = addressMatch(FINISH_OWNER, FINISH_OWNER, FINISH_OPERATOR);
    assert.equal(envWrong.ok, false);
    assert.match(envWrong.value, /FAILED — env address/);
    const invalid = addressMatch(FINISH_OWNER, FINISH_OWNER, '0x123');
    assert.equal(invalid.ok, false);
    const missing = addressMatch(undefined, FINISH_OWNER, undefined);
    assert.equal(missing.ok, false);
    assert.match(missing.value, /on-chain address was not read/);
  });

  it('compares operator balance with the exact 0.005 ETH target and never zeroes a failed read', () => {
    const below = operatorBalanceStatus(1_000_000_000_000_000n);
    assert.equal(below.ok, false);
    assert.match(below.value, /^1000000000000000 wei is below 5000000000000000 wei/);
    assert.match(below.value, /shortfall 4000000000000000 wei/);
    const current = operatorBalanceStatus(6_881_669_985_099_840n);
    assert.equal(current.ok, true);
    assert.match(current.value, /^6881669985099840 wei is at or above 5000000000000000 wei/);
    assert.match(current.value, /shortfall 0 wei/);
    const exact = operatorBalanceStatus(FINISH_TARGET_WEI);
    assert.equal(exact.ok, true);
    assert.match(exact.value, /^5000000000000000 wei is at or above 5000000000000000 wei/);
    assert.match(exact.value, /shortfall 0 wei/);
    const above = operatorBalanceStatus(FINISH_TARGET_WEI + 1n);
    assert.equal(above.ok, true);
    const failed = operatorBalanceStatus(undefined);
    assert.equal(failed.ok, false);
    assert.match(failed.value, /^FAILED — operator balance was not read$/);
    assert.equal(failed.value.includes('0 wei'), false, 'a failed balance read must never print zero wei');
  });

  it('extracts the first real error line from failed verify output and never returns empty', () => {
    const output = [
      '> aave-keeper-base@0.3.0 verify',
      '> npm run typecheck && npm run compile:contract',
      'TAP version 13',
      '# fail 0',
      'contract organization violation(s): 39',
      '  - buffy-workspace/honeycomb/drive/ChronosFlashArb.sol',
    ].join('\n');
    assert.equal(verifyFailureReason(output), 'contract organization violation(s): 39');
    const ansi = '\u001b[31mError:\u001b[0m check:contracts failed';
    assert.equal(verifyFailureReason(ansi), 'Error: check:contracts failed');
    assert.equal(verifyFailureReason(''), 'no output from npm run verify');
    assert.equal(verifyFailureReason('# tests 1\n# pass 1\n# fail 0\n'), 'no error line in npm run verify output');
    const long = `docs lint failed: ${'x'.repeat(400)}`;
    assert.equal(verifyFailureReason(long).length, 300);
    assert.match(verifyFailureReason(long), /\.\.\.$/);
    assert.equal(verifyFailureReason(long).includes('x'.repeat(400)), false);
  });

  it('prints the first error line and an honest banner when npm run verify fails', async () => {
    const rpc = await startFailingRpc('fake RPC refused the read');
    const binDir = mkdtempSync(join(tmpdir(), 'gate-100-bin-'));
    const fakeNpm = join(binDir, 'npm');
    writeFileSync(
      fakeNpm,
      "#!/bin/sh\nprintf '%s\\n' 'npm banner line' 'docs lint failed: 2 problem(s)' >&2\nexit 1\n",
      { mode: 0o755 },
    );
    try {
      const env: NodeJS.ProcessEnv = {
        ...process.env,
        RPC_URL: rpc.url,
        PATH: `${binDir}${delimiter}${process.env.PATH ?? ''}`,
      };
      for (const name of [
        'OWNER_ADDRESS',
        'OPERATOR_ADDRESS',
        'SIGNER_ADDRESS',
        'KEEPER_WEBHOOK_URL',
        'KEEPER_WEBHOOK_TOKEN',
      ]) {
        delete env[name];
      }
      const result = await runGate(env);
      assert.notEqual(result.status, 0, `a failed verify must exit non-zero: ${result.output}`);
      assert.match(
        result.output,
        /^FAIL\s+full verify\s+: exit code 1 — docs lint failed: 2 problem\(s\) \(first error line from npm run verify output\) — source npm run verify — read \d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} UTC/m,
      );
      assert.match(result.output, /^100\/100 gate: sends nothing on chain\./m);
      assert.match(result.output, /writes build and test artifacts/m);
      assert.match(result.output, /may read a loaded signer in memory/m);
      assert.equal(
        result.output.includes('no sends, no key reads, no writes'),
        false,
        'the banner must not claim the gate reads no key and writes no file',
      );
    } finally {
      await rpc.close();
      rmSync(binDir, { recursive: true, force: true });
    }
  });

  it('summarizes PASS and FAIL lines and exits non-zero when any line fails', () => {
    const at = new Date('2026-12-17T18:00:00Z');
    const pass: GateLine = { status: 'PASS', label: 'a', value: 'v', source: 's', readAt: at };
    const fail: GateLine = { status: 'FAIL', label: 'b', value: 'FAILED', source: 's', readAt: at };
    assert.deepEqual(summarizeGate([pass, pass]), { pass: 2, fail: 0, total: 2, exitCode: 0 });
    assert.deepEqual(summarizeGate([pass, fail]), { pass: 1, fail: 1, total: 2, exitCode: 1 });
  });
});

describe('gate-100 command', () => {
  it('prints FAILED and exits non-zero on a failed RPC read, never zero', async () => {
    const rpc = await startFailingRpc('fake RPC refused the read');
    const binDir = mkdtempSync(join(tmpdir(), 'gate-100-bin-'));
    const fakeNpm = join(binDir, 'npm');
    writeFileSync(fakeNpm, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
    try {
      const env: NodeJS.ProcessEnv = {
        ...process.env,
        RPC_URL: rpc.url,
        PATH: `${binDir}${delimiter}${process.env.PATH ?? ''}`,
      };
      for (const name of [
        'OWNER_ADDRESS',
        'OPERATOR_ADDRESS',
        'SIGNER_ADDRESS',
        'KEEPER_WEBHOOK_URL',
        'KEEPER_WEBHOOK_TOKEN',
      ]) {
        delete env[name];
      }
      const result = await runGate(env);
      assert.notEqual(result.status, 0, `a failed read must exit non-zero: ${result.output}`);
      assert.match(
        result.output,
        /^FAIL\s+chain id\s+: FAILED — fake RPC refused the read — source http:\/\/127\.0\.0\.1:\d+ — read \d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} UTC \(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} (?:PST|PDT)\)/m,
      );
      assert.match(
        result.output,
        /^FAIL\s+contract code\s+: FAILED — fake RPC refused the read/m,
      );
      assert.match(
        result.output,
        /^FAIL\s+owner address\s+: FAILED — fake RPC refused the read/m,
      );
      assert.match(
        result.output,
        /^FAIL\s+operator address\s+: FAILED — fake RPC refused the read/m,
      );
      assert.match(
        result.output,
        /^FAIL\s+operator balance\s+: FAILED — fake RPC refused the read/m,
      );
      assert.equal(/operator balance\s+: 0 wei/.test(result.output), false, 'a failed balance must never print zero');
      assert.match(
        result.output,
        /^FAIL\s+readiness 40-check\s+: FAILED — not run because a chain read failed/m,
      );
      assert.match(result.output, /^PASS\s+signer check\s+: NOT LOADED/m);
      assert.match(result.output, /^PASS\s+full verify\s+: exit code 0/m);
      assert.match(result.output, /^PASS\s+strict problems\s+: 0 problems/m);
      assert.match(result.output, /^PASS\s+proof count\s+: /m);
      assert.match(result.output, /^PASS\s+webhook env pair\s+: NOT LOADED/m);
      assert.match(result.output, /^PASS\s+rollback section\s+: present/m);
      assert.match(result.output, /^SUMMARY: PASS \d+ FAIL \d+ of 12 lines$/m);
      assert.ok(rpc.methods.length > 0, 'the gate must have made RPC reads');
      for (const method of rpc.methods) {
        assert.ok(READ_METHODS.has(method), `gate-100 called a non-read RPC method: ${method}`);
      }
    } finally {
      await rpc.close();
      rmSync(binDir, { recursive: true, force: true });
    }
  });

  it('contains no send, key or write call and reuses the readiness preflight', () => {
    const source = readFileSync(join(ROOT, 'scripts', 'gate-100.mjs'), 'utf8');
    const banned = [
      /eth_sendRawTransaction|eth_sendTransaction|eth_sign|sendTransaction|sendRawTransaction|writeContract|signMessage|signTypedData/,
      /privateKey|PRIVATE_KEY|KEYSTORE|keystore|readHiddenLine|decryptKeystore|createWalletClient|viem\/accounts/,
      /writeFileSync|appendFileSync|mkdirSync|renameSync|rmSync|unlinkSync|createWriteStream|\bBun\.write\b|\.writeFile\b/,
    ];
    for (const pattern of banned) {
      assert.equal(pattern.test(source), false, `scripts/gate-100.mjs must not contain ${pattern}`);
    }
    const methods = [...source.matchAll(/\beth_[A-Za-z]+/g)].map((match) => match[0]);
    assert.ok(methods.length >= 3, 'the gate must name its RPC read methods');
    for (const method of methods) {
      assert.ok(READ_METHODS.has(method), `scripts/gate-100.mjs names a non-read RPC method: ${method}`);
    }
    assert.match(source, /scripts\/preflight\.ts/, 'the readiness line must run the existing preflight');
    assert.match(source, /parseReadinessSummary/, 'the readiness line must parse the existing preflight output');
    assert.equal(
      /keeperFundedRow|flashLiquidatorRow|policyLimitRows/.test(source),
      false,
      'the gate must not copy the readiness checks',
    );
    assert.match(source, /if \(summary\.exitCode !== 0\) process\.exitCode = summary\.exitCode;/, 'a failed line must exit non-zero');
    assert.match(source, /sends nothing on chain/, 'the banner must say the gate sends nothing on chain');
    assert.match(source, /writes build and test artifacts/, 'the banner must say verify writes build and test artifacts');
    assert.match(source, /may read a loaded signer in memory/, 'the banner must say preflight may read a loaded signer in memory');
    assert.equal(
      source.includes('no sends, no key reads, no writes'),
      false,
      'the gate must not claim it reads no key and writes no file',
    );
    assert.match(source, /verifyFailureReason\(verify\.output\)/, 'a verify failure must print its first error line');
  });

  it('is wired as npm run gate:100 and carries a single-line phone command in the docs', () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as {
      scripts?: Record<string, string>;
    };
    assert.equal(pkg.scripts?.['gate:100'], 'node scripts/gate-100.mjs');
    const runbook = readFileSync(join(ROOT, 'docs', 'RUNBOOK.md'), 'utf8');
    assert.ok(runbook.includes('npm run gate:100'), 'docs/RUNBOOK.md must name npm run gate:100');
    const doc = readFileSync(join(ROOT, 'docs', 'PHONE-COMPLETE-STEPS.md'), 'utf8');
    const command = 'cd "$HOME/aave-keeper-base" && RPC_URL=https://ethereum-rpc.publicnode.com npm run gate:100';
    assert.match(doc, /## 100\/100 gate command/);
    assert.ok(doc.includes('```bash\n' + command + '\n```'), 'the docs must carry the one-line gate command');
    assert.equal(command.includes('\\'), false);
    assert.equal(command.includes('<<'), false);
    assert.equal(command.includes('!'), false);
  });
});
