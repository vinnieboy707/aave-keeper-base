// PURPOSE: Test file that checks debt loop.test for aave-keeper-base.
/**
 * Six-link debt loop check: all six links pass only on complete evidence, and
 * each broken link fails the check and raises one alert.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { DEBT_LOOP_LINKS, evaluateDebtLoop, formatDebtLoopReport, type DebtLoopEvidence } from '../src/debt-loop.js';

const CONTRACT = '0x00000000000000000000000000000000000000c1';
const OWNER = '0x00000000000000000000000000000000000000a1';
const USER = '0x00000000000000000000000000000000000000b1';

function validEvidence(): DebtLoopEvidence {
  return {
    txHash: `0x${'ab'.repeat(32)}`,
    block: 26656001,
    evaluatedAtUtc: '2026-12-18T12:00:00.000Z',
    borrowerHealth: {
      user: USER,
      healthBefore: 0.94,
      healthAfter: 1.08,
      source: 'Aave Pool getUserAccountData(user)',
      readUtc: '2026-12-18T11:59:59.000Z',
    },
    oraclePrice: {
      asset: 'WETH',
      priceUsd: 3120.5,
      maxAgeSeconds: 300,
      source: 'AaveOracle.getAssetPrice(WETH)',
      readUtc: '2026-12-18T11:59:58.000Z',
    },
    liquidationCall: {
      status: 'success',
      eventFound: true,
      liquidator: CONTRACT,
      contract: CONTRACT,
      debtCoveredRaw: '500000000000000000',
      requestedDebtRaw: '600000000000000000',
      source: 'receipt LiquidationCall log on Aave Pool',
      readUtc: '2026-12-18T11:59:57.000Z',
    },
    swapPath: {
      allowed: true,
      swaps: 2,
      collateralOutRaw: '1000000000000000000',
      minOutRaw: '900000000000000000',
      source: 'receipt Uniswap V3 Swap logs and allowed path read',
      readUtc: '2026-12-18T11:59:56.000Z',
    },
    ownerCredit: {
      owner: OWNER,
      asset: 'WETH',
      balanceBeforeRaw: '1000000000000000000',
      balanceAfterRaw: '1005000000000000000',
      expectedProfitRaw: '4000000000000000',
      source: 'WETH.balanceOf(owner) before and after receipt',
      readUtc: '2026-12-18T11:59:55.000Z',
    },
    gasSpent: {
      gasUsed: '350000',
      effectiveGasPriceWei: '20000000000',
      gasCostWei: '7000000000000000',
      gasCapWei: '20000000000000000',
      netProfitRaw: '4000000000000000',
      minProfitRaw: '1000000000000000',
      source: 'receipt gasUsed, effectiveGasPrice and Liquidated profit',
      readUtc: '2026-12-18T11:59:54.000Z',
    },
  };
}

function failed(e: DebtLoopEvidence): string[] {
  const verdict = evaluateDebtLoop(e);
  assert.equal(verdict.ok, false);
  assert.ok(verdict.alert, 'a failed check must carry an alert');
  assert.equal(verdict.alert.level, 'error');
  return verdict.failed;
}

function runCli(args: string[], env: NodeJS.ProcessEnv): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--import', 'tsx', 'scripts/debt-loop.ts', ...args], {
      cwd: process.cwd(),
      env,
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString();
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    child.on('error', reject);
    child.on('close', (code) => resolve({ code: code ?? 1, stdout, stderr }));
  });
}

const CLEAN_ENV: NodeJS.ProcessEnv = {
  PATH: process.env.PATH,
  HOME: mkdtempSync(join(tmpdir(), 'debt-loop-home-')),
  NO_COLOR: '1',
};

describe('six-link debt loop check', () => {
  it('passes only when all six links pass and reports source, UTC and PT for each', () => {
    const verdict = evaluateDebtLoop(validEvidence());
    assert.equal(verdict.ok, true);
    assert.equal(verdict.alert, undefined);
    assert.deepEqual(
      verdict.links.map((link) => link.link),
      [...DEBT_LOOP_LINKS],
    );
    assert.equal(verdict.links.length, 6);
    assert.ok(verdict.links.every((link) => link.ok));
    assert.equal(verdict.failed.length, 0);
    const health = verdict.links[0];
    assert.equal(health?.readUtc, '2026-12-18T11:59:59.000Z');
    assert.equal(health?.readPt, '2026-12-18 03:59:59 AM PST');
    const report = formatDebtLoopReport(verdict, false);
    assert.equal(report[0], '== DEBT LOOP CHECK ==');
    for (const name of DEBT_LOOP_LINKS) {
      assert.ok(report.some((line) => line.includes(`[PASS] ${name}`)));
    }
    assert.ok(report.at(-1)?.includes('DEBT LOOP PASS'));
    assert.ok(report.some((line) => line.includes('read_utc=') && line.includes('read_pt=')));
  });

  it('fails when borrower health breaks: healthy before or no improvement after', () => {
    const healthy = validEvidence();
    healthy.borrowerHealth.healthBefore = 1.02;
    assert.deepEqual(failed(healthy), ['borrowerHealth']);
    const worse = validEvidence();
    worse.borrowerHealth.healthAfter = 0.94;
    assert.deepEqual(failed(worse), ['borrowerHealth']);
    const verdict = evaluateDebtLoop(worse);
    assert.match(verdict.alert?.message ?? '', /borrowerHealth/);
    assert.match(formatDebtLoopReport(verdict, false).join('\n'), /\[FAIL\] borrowerHealth/);
  });

  it('fails when oracle price breaks: stale price or zero price', () => {
    const stale = validEvidence();
    stale.oraclePrice.readUtc = '2026-12-18T11:50:00.000Z';
    assert.deepEqual(failed(stale), ['oraclePrice']);
    const zero = validEvidence();
    zero.oraclePrice.priceUsd = 0;
    assert.deepEqual(failed(zero), ['oraclePrice']);
  });

  it('fails when the liquidation call breaks: reverted, missing event, wrong liquidator or over-cover', () => {
    const reverted = validEvidence();
    reverted.liquidationCall.status = 'reverted';
    assert.deepEqual(failed(reverted), ['liquidationCall']);
    const missing = validEvidence();
    missing.liquidationCall.eventFound = false;
    assert.deepEqual(failed(missing), ['liquidationCall']);
    const wrong = validEvidence();
    wrong.liquidationCall.liquidator = OWNER;
    assert.deepEqual(failed(wrong), ['liquidationCall']);
    const over = validEvidence();
    over.liquidationCall.debtCoveredRaw = '700000000000000000';
    assert.deepEqual(failed(over), ['liquidationCall']);
  });

  it('fails when the swap path breaks: not allowed, no swap or output below minimum', () => {
    const blocked = validEvidence();
    blocked.swapPath.allowed = false;
    assert.deepEqual(failed(blocked), ['swapPath']);
    const noSwap = validEvidence();
    noSwap.swapPath.swaps = 0;
    assert.deepEqual(failed(noSwap), ['swapPath']);
    const short = validEvidence();
    short.swapPath.collateralOutRaw = '800000000000000000';
    assert.deepEqual(failed(short), ['swapPath']);
  });

  it('fails when owner credit breaks: credit below expected or no profit expected', () => {
    const short = validEvidence();
    short.ownerCredit.balanceAfterRaw = '1001000000000000000';
    assert.deepEqual(failed(short), ['ownerCredit']);
    const zero = validEvidence();
    zero.ownerCredit.expectedProfitRaw = '0';
    assert.deepEqual(failed(zero), ['ownerCredit']);
  });

  it('fails when gas spent breaks: cost mismatch, over cap or net below floor', () => {
    const wrongCost = validEvidence();
    wrongCost.gasSpent.gasCostWei = '1';
    assert.deepEqual(failed(wrongCost), ['gasSpent']);
    const overCap = validEvidence();
    overCap.gasSpent.gasCapWei = '1000000000000000';
    assert.deepEqual(failed(overCap), ['gasSpent']);
    const lowNet = validEvidence();
    lowNet.gasSpent.netProfitRaw = '500000000000000';
    assert.deepEqual(failed(lowNet), ['gasSpent']);
  });

  it('fails when a link read lacks source or a UTC read time, and rejects a missing receipt', () => {
    const noSource = validEvidence();
    noSource.ownerCredit.source = ' ';
    assert.deepEqual(failed(noSource), ['ownerCredit']);
    const noTime = validEvidence();
    noTime.swapPath.readUtc = '2026-12-18 03:59:56';
    assert.deepEqual(failed(noTime), ['swapPath']);
    const noReceipt = validEvidence();
    noReceipt.txHash = '';
    const verdict = evaluateDebtLoop(noReceipt);
    assert.equal(verdict.ok, false);
    assert.match(verdict.alert?.message ?? '', /receipt: txHash is missing/);
  });

  it('CLI exits 0 on a passing file, exits 1 on a broken file and delivers the alert', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'debt-loop-'));
    try {
      const good = join(dir, 'good.json');
      writeFileSync(good, JSON.stringify(validEvidence()));
      const pass = await runCli([good], CLEAN_ENV);
      assert.equal(pass.code, 0, pass.stderr);
      assert.match(pass.stdout, /DEBT LOOP PASS: all six links pass/);

      const badEvidence = validEvidence();
      badEvidence.liquidationCall.status = 'reverted';
      const bad = join(dir, 'bad.json');
      writeFileSync(bad, JSON.stringify(badEvidence));
      const noAlert = await runCli([bad], CLEAN_ENV);
      assert.equal(noAlert.code, 1);
      assert.match(noAlert.stdout, /\[FAIL\] liquidationCall/);
      assert.match(noAlert.stderr, /ALERT NOT SENT: no alert channel/);

      const bodies: string[] = [];
      const server = createServer((req: IncomingMessage, res: ServerResponse) => {
        let body = '';
        req.on('data', (chunk: Buffer) => {
          body += chunk.toString();
        });
        req.on('end', () => {
          bodies.push(body);
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end('{}');
        });
      });
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      const address = server.address();
      assert.ok(address !== null && typeof address === 'object');
      try {
        const alertEnv = { ...CLEAN_ENV, ALERT_WEBHOOK_URL: `http://127.0.0.1:${address.port}/hook` };
        const sent = await runCli([bad], alertEnv);
        assert.equal(sent.code, 1);
        assert.match(sent.stderr, /ALERT SENT on 1 channel/);
        assert.equal(bodies.length, 1);
        assert.match(bodies[0] ?? '', /Debt loop broken: liquidationCall/);
      } finally {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
      if (CLEAN_ENV.HOME !== undefined) rmSync(CLEAN_ENV.HOME, { recursive: true, force: true });
    }
  });

  it('pins the CLI to read the evidence only, send no transaction and call sendAlert on a break', () => {
    const source = readFileSync('scripts/debt-loop.ts', 'utf8');
    assert.ok(source.includes("from '../src/debt-loop.js'"));
    assert.ok(source.includes('await sendAlert(config'));
    assert.ok(source.includes('process.exitCode = 1'));
    assert.ok(!source.includes('writeFileSync'));
    assert.ok(!source.includes('sendTransaction'));
    const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { scripts?: Record<string, string> };
    assert.ok(pkg.scripts?.['debt-loop']?.includes('scripts/debt-loop.ts'));
  });
});
