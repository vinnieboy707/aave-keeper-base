/**
 * The one deploy process gate.
 *
 * A deploy passes only when five agents pass: verify exit 0, real-state proof,
 * completed_stages row, rollback line and the deploy process wiring. These
 * tests pin the passing case and each refusal, including the two named by the
 * queue row: a missing verify exit 0 and a missing rollback line. They also pin
 * that fewer than five agent reports fails, and that the CLI starts all five
 * agents and never signs, sends or reads a key.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { describe, it } from 'node:test';
import {
  DEPLOY_GATE_AGENTS,
  DEPLOY_GATE_PATHS,
  evaluateDeployGate,
  type AgentPass,
  type CompletedStageRow,
  type DeployGateInput,
  type RealStateProof,
} from '../src/deploy-gate.js';

const NOW = Date.parse('2026-12-18T07:30:00Z');

const PROOF: RealStateProof = {
  ok: true,
  chainId: 1,
  block: 26_656_689,
  source: 'read-only RPC https://ethereum-rpc.publicnode.com (eth_chainId and eth_blockNumber)',
  value: 'chain_id=1 block=26656689',
  readUtc: '2026-12-18T07:29:00Z',
  readPt: '2026-12-17 23:29:00 PST',
};

const STAGE: CompletedStageRow = {
  id: 999,
  stage: 'deploy',
  piece: 'deploy gate proof',
  repo: 'vinnieboy707/aave-keeper-base',
  evidence: 'deploy gate requires verify exit 0, real-state proof, completed_stages row, rollback line and five agent passes',
  source: 'public.completed_stages read back',
  completed_at: '2026-12-18T07:20:00Z',
};

const ROLLBACK_DOC = `# Deploy rollback lines

| Deploy path | What it deploys | Rollback command (exact) |
| --- | --- | --- |
| \`scripts/deploy.ts\` | Local contract deploy | \`cast send <contract> "setPaused(bool)" true && cast send <contract> "setOperator(address)" <zero>\` |
| \`.github/workflows/deploy.yml\` | CI contract deploy | \`cast send <contract> "setPaused(bool)" true && cast send <contract> "setOperator(address)" <zero>\` |
`;

function reports(): AgentPass[] {
  return DEPLOY_GATE_AGENTS.map((agent) => ({
    id: agent.id,
    role: agent.role,
    pass: true,
    value: `${agent.role} pass`,
    source: `agent ${agent.id}`,
    readUtc: '2026-12-18T07:29:00Z',
    readPt: '2026-12-17 23:29:00 PST',
  }));
}

function input(over: Partial<DeployGateInput> = {}): DeployGateInput {
  return {
    expectedChainId: 1,
    verifyExitCode: 0,
    realStateProof: PROOF,
    completedStage: STAGE,
    rollbackDoc: ROLLBACK_DOC,
    rollbackPaths: DEPLOY_GATE_PATHS,
    agentPasses: reports(),
    nowMs: NOW,
    ...over,
  };
}

describe('deploy gate rules', () => {
  it('passes when all five agents report pass and every rule is met', () => {
    const result = evaluateDeployGate(input());
    assert.equal(result.ok, true, result.problems.join('; '));
    assert.equal(result.agentsReported, 5);
  });

  it('fails when verify did not exit 0', () => {
    const result = evaluateDeployGate(input({ verifyExitCode: 1 }));
    assert.equal(result.ok, false);
    assert.ok(result.problems.some((problem) => problem.includes('verify: exit code 1, expected 0')), result.problems.join('; '));
  });

  it('fails when verify exit 0 is missing', () => {
    const result = evaluateDeployGate(input({ verifyExitCode: undefined }));
    assert.equal(result.ok, false);
    assert.ok(result.problems.some((problem) => /verify: MISSING_VALUE/.test(problem)), result.problems.join('; '));
  });

  it('fails when the rollback line is missing', () => {
    const withoutLine = ROLLBACK_DOC.split('\n')
      .filter((line) => !line.startsWith('| `scripts/deploy.ts`'))
      .join('\n');
    const result = evaluateDeployGate(input({ rollbackDoc: withoutLine }));
    assert.equal(result.ok, false);
    assert.ok(
      result.problems.some((problem) =>
        problem.includes('rollback line: MISSING_VALUE deploy path scripts/deploy.ts has no row in docs/ROLLBACK.md'),
      ),
      result.problems.join('; '),
    );
  });

  it('fails when a rollback row has no exact command in backticks', () => {
    const emptyCommand = ROLLBACK_DOC.replace(
      /`cast send <contract> "setPaused\(bool\)" true && cast send <contract> "setOperator\(address\)" <zero>`/,
      '—',
    );
    const result = evaluateDeployGate(input({ rollbackDoc: emptyCommand }));
    assert.equal(result.ok, false);
    assert.ok(
      result.problems.some((problem) => problem.includes('has no exact rollback command in backticks')),
      result.problems.join('; '),
    );
  });

  it('fails when the real-state proof is missing, stale or on another chain', () => {
    const missing = evaluateDeployGate(input({ realStateProof: undefined }));
    assert.equal(missing.ok, false);
    assert.ok(missing.problems.some((problem) => problem.includes('real-state proof: MISSING_VALUE')));
    const stale = evaluateDeployGate(input({ realStateProof: { ...PROOF, readUtc: '2026-12-18T06:00:00Z' } }));
    assert.equal(stale.ok, false);
    assert.ok(stale.problems.some((problem) => problem.includes('real-state proof: STALE')));
    const wrongChain = evaluateDeployGate(input({ realStateProof: { ...PROOF, chainId: 8453 } }));
    assert.equal(wrongChain.ok, false);
    assert.ok(wrongChain.problems.some((problem) => problem.includes('does not equal CHAIN_ID 1')));
    const noPt = evaluateDeployGate(input({ realStateProof: { ...PROOF, readPt: undefined } }));
    assert.equal(noPt.ok, false);
    assert.ok(noPt.problems.some((problem) => problem.includes('read_pt is missing')));
  });

  it('fails when the completed_stages row is missing or incomplete', () => {
    const missing = evaluateDeployGate(input({ completedStage: undefined }));
    assert.equal(missing.ok, false);
    assert.ok(missing.problems.some((problem) => problem.includes('completed_stages: MISSING_VALUE')));
    const incomplete = evaluateDeployGate(input({ completedStage: { ...STAGE, source: '' } }));
    assert.equal(incomplete.ok, false);
    assert.ok(incomplete.problems.some((problem) => problem.includes('completed_stages: MISSING_VALUE source is missing')));
  });

  it('fails when fewer than five agents report', () => {
    const four = reports().slice(0, 4);
    const result = evaluateDeployGate(input({ agentPasses: four }));
    assert.equal(result.ok, false);
    assert.ok(result.problems.some((problem) => problem.includes('fewer than five reported (4 of 5)')), result.problems.join('; '));
  });

  it('fails when any agent reports fail', () => {
    const failed = reports().map((report) =>
      report.role === 'rollback-line' ? { ...report, pass: false, value: 'rollback line FAILED' } : report,
    );
    const result = evaluateDeployGate(input({ agentPasses: failed }));
    assert.equal(result.ok, false);
    assert.ok(result.problems.some((problem) => problem.includes('rollback-line) FAILED')), result.problems.join('; '));
  });

  it('fails when an agent reports twice or an unknown agent reports', () => {
    const duplicate = reports();
    duplicate.push({ ...duplicate[0]!, value: 'second report' });
    const result = evaluateDeployGate(input({ agentPasses: duplicate }));
    assert.equal(result.ok, false);
    assert.ok(result.problems.some((problem) => problem.includes('reported 2 times, expected once')));
    const unknown = reports();
    unknown.push({ ...unknown[0]!, id: 'deadbeef', role: 'verify' });
    const unknownResult = evaluateDeployGate(input({ agentPasses: unknown }));
    assert.equal(unknownResult.ok, false);
    assert.ok(unknownResult.problems.some((problem) => problem.includes('unknown agent deadbeef reported')));
  });
});

describe('deploy gate CLI and wiring', () => {
  it('starts all five agents and uses the pure evaluator', () => {
    const source = readFileSync('scripts/deploy-gate.ts', 'utf8');
    for (const role of DEPLOY_GATE_AGENTS.map((agent) => agent.role)) {
      assert.ok(source.includes(`'${role}'`) || source.includes(`run${role.replace(/(^|-)(\w)/g, (_m, _d, c: string) => c.toUpperCase())}`), `CLI does not start the ${role} agent`);
    }
    assert.match(source, /const verify = await verifyPromise;[\s\S]*const proof = await runProofAgent\(chainId, rpcUrl\);/);
    assert.match(source, /evaluateDeployGate\(/);
    assert.match(source, /process\.exitCode = 1/, 'a failed gate must exit non-zero');
    const banned = [
      /eth_sendRawTransaction|eth_sendTransaction|eth_sign|sendTransaction|sendRawTransaction|writeContract|signMessage|signTypedData/,
      /privateKey|PRIVATE_KEY|KEYSTORE|keystore|createWalletClient|viem\/accounts/,
    ];
    for (const pattern of banned) {
      assert.equal(pattern.test(source), false, `scripts/deploy-gate.ts must not contain ${pattern}`);
    }
  });

  it('runs all five agents and exits 0 only when verify exits 0 and every input is present', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'deploy-gate-'));
    const fakeNpm = join(dir, process.platform === 'win32' ? 'npm.cmd' : 'npm');
    const server = createServer((request, response) => {
      let body = '';
      request.on('data', (chunk: Buffer | string) => {
        body += chunk.toString();
      });
      request.on('end', () => {
        const call = JSON.parse(body) as { id: number; method: string };
        const result = call.method === 'eth_chainId' ? '0x1' : call.method === 'eth_blockNumber' ? '0x196c0c1' : undefined;
        response.setHeader('content-type', 'application/json');
        response.end(
          JSON.stringify(
            result === undefined
              ? { jsonrpc: '2.0', id: call.id, error: { code: -32601, message: `mock has no ${call.method}` } }
              : { jsonrpc: '2.0', id: call.id, result },
          ),
        );
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as AddressInfo).port;
    const runGate = (verifyExit: number): Promise<{ status: number | null; output: string }> => {
      // Verify must not inherit the gate's CHAIN_ID: tests/prepared.test.ts builds a Base wallet from the default chain.
      writeFileSync(
        fakeNpm,
        `#!/bin/sh\nif [ -n "$CHAIN_ID" ]; then exit 9; fi\ncase "$*" in *verify*) exit ${String(verifyExit)} ;; *) exit 0 ;; esac\n`,
      );
      chmodSync(fakeNpm, 0o755);
      return new Promise((resolve) => {
        const child = spawn(process.execPath, ['--import', 'tsx', 'scripts/deploy-gate.ts'], {
          env: {
            ...process.env,
            PATH: `${dir}${delimiter}${process.env.PATH ?? ''}`,
            CHAIN_ID: '1',
            RPC_URL: `http://127.0.0.1:${String(port)}`,
            DEPLOY_GATE_STAGE_JSON: JSON.stringify(STAGE),
          },
        });
        let output = '';
        child.stdout.on('data', (chunk: Buffer) => {
          output += chunk.toString();
        });
        child.stderr.on('data', (chunk: Buffer) => {
          output += chunk.toString();
        });
        child.on('close', (status) => resolve({ status, output }));
      });
    };
    try {
      const green = await runGate(0);
      assert.equal(green.status, 0, green.output);
      assert.match(green.output, /deploy gate OK: verify exit 0/);
      assert.match(green.output, /5 of 5 agent passes/);
      assert.match(green.output, /agent 124e55c4 verify: npm run verify exit 0/);
      for (const agent of DEPLOY_GATE_AGENTS) {
        assert.match(green.output, new RegExp(`PASS  agent ${agent.id} ${agent.role}:`), `missing PASS line for ${agent.id}`);
      }
      const red = await runGate(1);
      assert.notEqual(red.status, 0, 'a verify exit 1 must fail the gate');
      assert.match(red.output, /deploy gate FAILED/);
      assert.match(red.output, /verify: exit code 1, expected 0/);
    } finally {
      server.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('is one deployment process: package script, workflow, deploy.ts and rollback rows agree', () => {
    const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { scripts?: Record<string, string> };
    assert.equal(pkg.scripts?.['deploy:gate'], 'tsx scripts/deploy-gate.ts');
    const workflow = readFileSync('.github/workflows/deploy.yml', 'utf8');
    assert.match(workflow, /npm run deploy:gate/, 'the deploy workflow must run the deploy gate');
    assert.match(workflow, /npm run deploy:contract/, 'the deploy workflow must still run the deploy script');
    const deploy = readFileSync('scripts/deploy.ts', 'utf8');
    assert.match(deploy, /npm run deploy:gate/, 'deploy.ts --confirm must run the deploy gate before signing');
    const rollback = readFileSync('docs/ROLLBACK.md', 'utf8');
    for (const path of DEPLOY_GATE_PATHS) {
      assert.ok(rollback.includes(`\`${path}\``), `docs/ROLLBACK.md must have a rollback row for ${path}`);
    }
  });
});
