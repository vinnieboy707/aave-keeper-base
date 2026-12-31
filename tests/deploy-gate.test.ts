// PURPOSE: Test file that checks deploy gate.test for aave-keeper-base.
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

  it('fails when the completed_stages proof is older than 30 minutes', () => {
    const stale = evaluateDeployGate(input({ completedStage: { ...STAGE, completed_at: '2026-12-18T06:55:00Z' } }));
    assert.equal(stale.ok, false);
    assert.ok(
      stale.problems.some((problem) => problem.includes('completed_stages: STALE completed_at')),
      stale.problems.join('; '),
    );
    assert.ok(stale.problems.some((problem) => problem.includes('older than 1800 seconds')));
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

interface GateHarnessOptions {
  stageRows?: (id: string) => Record<string, unknown>[];
  stageStatus?: number;
  stageBody?: string;
}

async function createGateHarness(options: GateHarnessOptions = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'deploy-gate-'));
  const fakeNpm = join(dir, process.platform === 'win32' ? 'npm.cmd' : 'npm');
  const server = createServer((request, response) => {
    if (request.method === 'GET' && request.url !== undefined && request.url.startsWith('/rest/v1/completed_stages')) {
      const parsedUrl = new URL(request.url, 'http://127.0.0.1');
      const filter = parsedUrl.searchParams.get('id') ?? '';
      const id = filter.startsWith('eq.') ? decodeURIComponent(filter.slice(3)) : '';
      response.setHeader('content-type', 'application/json');
      if (options.stageStatus !== undefined && options.stageStatus !== 200) {
        response.statusCode = options.stageStatus;
        response.end(options.stageBody ?? '');
        return;
      }
      if (options.stageBody !== undefined) {
        response.end(options.stageBody);
        return;
      }
      response.end(JSON.stringify(options.stageRows?.(id) ?? []));
      return;
    }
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
  const runGate = (envOver: Record<string, string | undefined> = {}, verifyExit = 0): Promise<{ status: number | null; output: string }> => {
    // Verify must not inherit the gate's CHAIN_ID: tests/prepared.test.ts builds a Base wallet from the default chain.
    writeFileSync(
      fakeNpm,
      `#!/bin/sh\nif [ -n "$CHAIN_ID" ]; then exit 9; fi\ncase "$*" in *verify*) exit ${String(verifyExit)} ;; *) exit 0 ;; esac\n`,
    );
    chmodSync(fakeNpm, 0o755);
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      PATH: `${dir}${delimiter}${process.env.PATH ?? ''}`,
      HOME: dir,
      XDG_CONFIG_HOME: dir,
      CHAIN_ID: '1',
      RPC_URL: `http://127.0.0.1:${String(port)}`,
      SUPABASE_URL: `http://127.0.0.1:${String(port)}`,
      SUPABASE_SERVICE_KEY: 'test-key',
      DEPLOY_GATE_STAGE_FILE: join(dir, 'deploy-gate-stage.json'),
    };
    delete env.DEPLOY_GATE_STAGE_JSON;
    delete env.NEXT_PUBLIC_SUPABASE_URL;
    for (const [name, value] of Object.entries(envOver)) {
      if (value === undefined) delete env[name];
      else env[name] = value;
    }
    return new Promise((resolve) => {
      const child = spawn(process.execPath, ['--import', 'tsx', 'scripts/deploy-gate.ts'], { env });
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
  const cleanup = () => {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  };
  return { dir, runGate, cleanup };
}

function freshStage(over: Partial<CompletedStageRow> = {}): CompletedStageRow {
  return { ...STAGE, completed_at: new Date(Date.now() - 60_000).toISOString(), ...over };
}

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
    const stage = freshStage();
    const harness = await createGateHarness({ stageRows: (id) => (id === String(stage.id) ? [{ ...stage }] : []) });
    try {
      const env = { DEPLOY_GATE_STAGE_JSON: JSON.stringify(stage), DEPLOY_GATE_STAGE_FILE: join(harness.dir, 'missing.json') };
      const green = await harness.runGate(env, 0);
      assert.equal(green.status, 0, green.output);
      assert.match(green.output, /deploy gate OK: verify exit 0/);
      assert.match(green.output, /completed_stages id 999 verified in public\.completed_stages/);
      assert.match(green.output, /5 of 5 agent passes/);
      assert.match(green.output, /agent 124e55c4 verify: npm run verify exit 0/);
      for (const agent of DEPLOY_GATE_AGENTS) {
        assert.match(green.output, new RegExp(`PASS  agent ${agent.id} ${agent.role}:`), `missing PASS line for ${agent.id}`);
      }
      const red = await harness.runGate(env, 1);
      assert.notEqual(red.status, 0, 'a verify exit 1 must fail the gate');
      assert.match(red.output, /deploy gate FAILED/);
      assert.match(red.output, /verify: exit code 1, expected 0/);
    } finally {
      harness.cleanup();
    }
  });

  it('refuses a missing stage file and tells the operator the exact step to run', async () => {
    const harness = await createGateHarness({ stageRows: () => [] });
    try {
      const stageFile = join(harness.dir, 'state', 'deploy-gate-stage.json');
      const result = await harness.runGate({ DEPLOY_GATE_STAGE_FILE: stageFile, DEPLOY_GATE_STAGE_JSON: undefined });
      assert.notEqual(result.status, 0, 'a missing stage file must fail the gate');
      assert.match(result.output, /FAILED completed_stages row is missing:/);
      assert.ok(result.output.includes(stageFile), 'the message must name the missing file');
      assert.match(result.output, /SELECT row_to_json\(s\) FROM public\.completed_stages/);
      assert.match(result.output, /then rerun npm run deploy:gate/);
      assert.equal(/deploy gate OK/.test(result.output), false, 'a missing file must never pass');
    } finally {
      harness.cleanup();
    }
  });

  it('refuses unreadable stage JSON and never falls back to an empty or guessed row', async () => {
    const harness = await createGateHarness({ stageRows: () => [] });
    try {
      const stageFile = join(harness.dir, 'deploy-gate-stage.json');
      writeFileSync(stageFile, '{"id": 999, ');
      const result = await harness.runGate({ DEPLOY_GATE_STAGE_FILE: stageFile, DEPLOY_GATE_STAGE_JSON: undefined });
      assert.notEqual(result.status, 0, 'invalid JSON must fail the gate');
      assert.match(result.output, /FAILED completed_stages row is not valid JSON:/);
      assert.ok(result.output.includes(stageFile), 'the message must name the bad file');
      assert.match(result.output, /then rerun npm run deploy:gate/);
      assert.equal(/deploy gate OK/.test(result.output), false, 'bad JSON must never pass');
    } finally {
      harness.cleanup();
    }
  });

  it('refuses a stage row id that does not exist in public.completed_stages', async () => {
    const stage = freshStage({ id: 424242 });
    const harness = await createGateHarness({ stageRows: () => [] });
    try {
      const result = await harness.runGate({
        DEPLOY_GATE_STAGE_JSON: JSON.stringify(stage),
        DEPLOY_GATE_STAGE_FILE: join(harness.dir, 'missing.json'),
      });
      assert.notEqual(result.status, 0, 'an unknown completed_stages id must fail the gate');
      assert.match(result.output, /FAILED completed_stages id=424242 does not exist in public\.completed_stages/);
      assert.equal(/deploy gate OK/.test(result.output), false, 'an unknown row id must never pass');
    } finally {
      harness.cleanup();
    }
  });

  it('refuses a completed_stages proof older than 30 minutes', async () => {
    const stale = freshStage({ completed_at: new Date(Date.now() - 31 * 60 * 1000).toISOString() });
    const harness = await createGateHarness({ stageRows: (id) => (id === String(stale.id) ? [{ ...stale }] : []) });
    try {
      const result = await harness.runGate({
        DEPLOY_GATE_STAGE_JSON: JSON.stringify(stale),
        DEPLOY_GATE_STAGE_FILE: join(harness.dir, 'missing.json'),
      });
      assert.notEqual(result.status, 0, 'a stage proof older than 30 minutes must fail the gate');
      assert.match(result.output, /completed_stages: STALE completed_at/);
      assert.match(result.output, /older than 1800 seconds/);
      assert.equal(/deploy gate OK/.test(result.output), false, 'a stale proof must never pass');
    } finally {
      harness.cleanup();
    }
  });

  it('refuses a live completed_stages row that does not match the local JSON row', async () => {
    const local = freshStage();
    const evidenceHarness = await createGateHarness({
      stageRows: (id) => (id === String(local.id) ? [{ ...local, evidence: 'a different live evidence string' }] : []),
    });
    try {
      const evidence = await evidenceHarness.runGate({
        DEPLOY_GATE_STAGE_JSON: JSON.stringify(local),
        DEPLOY_GATE_STAGE_FILE: join(evidenceHarness.dir, 'missing.json'),
      });
      assert.notEqual(evidence.status, 0, 'a live row with different evidence must fail the gate');
      assert.match(
        evidence.output,
        /FAILED completed_stages id=999 .*evidence does not match the live public\.completed_stages row/,
        evidence.output,
      );
      assert.match(evidence.output, /then rerun npm run deploy:gate/);
      assert.equal(/deploy gate OK/.test(evidence.output), false, 'a mismatched live row must never pass');
    } finally {
      evidenceHarness.cleanup();
    }
    const completedHarness = await createGateHarness({
      stageRows: (id) =>
        id === String(local.id) ? [{ ...local, completed_at: new Date(Date.now() - 5 * 60 * 1000).toISOString() }] : [],
    });
    try {
      const completed = await completedHarness.runGate({
        DEPLOY_GATE_STAGE_JSON: JSON.stringify(local),
        DEPLOY_GATE_STAGE_FILE: join(completedHarness.dir, 'missing.json'),
      });
      assert.notEqual(completed.status, 0, 'a live row with a different completed_at must fail the gate');
      assert.match(completed.output, /completed_at does not match the live public\.completed_stages row/, completed.output);
      assert.equal(/deploy gate OK/.test(completed.output), false, 'a mismatched completed_at must never pass');
    } finally {
      completedHarness.cleanup();
    }
    const idHarness = await createGateHarness({
      stageRows: (id) => (id === String(local.id) ? [{ ...local, id: 1000 }] : []),
    });
    try {
      const wrongId = await idHarness.runGate({
        DEPLOY_GATE_STAGE_JSON: JSON.stringify(local),
        DEPLOY_GATE_STAGE_FILE: join(idHarness.dir, 'missing.json'),
      });
      assert.notEqual(wrongId.status, 0, 'a live row with a different id must fail the gate');
      assert.match(wrongId.output, /id 999 does not match the live row id 1000/, wrongId.output);
      assert.equal(/deploy gate OK/.test(wrongId.output), false, 'a mismatched live row id must never pass');
    } finally {
      idHarness.cleanup();
    }
  });

  it('refuses a failed live completed_stages read with the exact next step', async () => {
    const local = freshStage();
    const missingEnv = await createGateHarness({ stageRows: () => [] });
    try {
      const result = await missingEnv.runGate({
        DEPLOY_GATE_STAGE_JSON: JSON.stringify(local),
        DEPLOY_GATE_STAGE_FILE: join(missingEnv.dir, 'missing.json'),
        SUPABASE_URL: undefined,
        SUPABASE_SERVICE_KEY: undefined,
        SUPABASE_SECRET_KEY: undefined,
        SERVICE_ROLE_KEY: undefined,
        SUPABASE_SERVICE_ROLE_KEY: undefined,
        SUPABASE_KEY: undefined,
      });
      assert.notEqual(result.status, 0, 'a missing Supabase URL and key must fail the gate');
      assert.match(result.output, /FAILED cannot verify completed_stages id=999: missing/, result.output);
      assert.match(result.output, /then rerun npm run deploy:gate/, result.output);
      assert.equal(/deploy gate OK/.test(result.output), false, 'missing credentials must never pass');
    } finally {
      missingEnv.cleanup();
    }
    const refused = await createGateHarness({ stageStatus: 503, stageBody: 'upstream error' });
    try {
      const result = await refused.runGate({
        DEPLOY_GATE_STAGE_JSON: JSON.stringify(local),
        DEPLOY_GATE_STAGE_FILE: join(refused.dir, 'missing.json'),
      });
      assert.notEqual(result.status, 0, 'an HTTP refusal from the live read must fail the gate');
      assert.match(result.output, /public\.completed_stages read refused http 503/, result.output);
      assert.match(result.output, /then rerun npm run deploy:gate/, result.output);
      assert.equal(/deploy gate OK/.test(result.output), false, 'a refused live read must never pass');
    } finally {
      refused.cleanup();
    }
    const badJson = await createGateHarness({ stageBody: 'not-json' });
    try {
      const result = await badJson.runGate({
        DEPLOY_GATE_STAGE_JSON: JSON.stringify(local),
        DEPLOY_GATE_STAGE_FILE: join(badJson.dir, 'missing.json'),
      });
      assert.notEqual(result.status, 0, 'invalid JSON from the live read must fail the gate');
      assert.match(result.output, /public\.completed_stages returned invalid JSON/, result.output);
      assert.match(result.output, /then rerun npm run deploy:gate/, result.output);
      assert.equal(/deploy gate OK/.test(result.output), false, 'invalid live JSON must never pass');
    } finally {
      badJson.cleanup();
    }
  });

  it('passes the Supabase and stage env to every deploy step that runs the gate', () => {
    const workflow = readFileSync('.github/workflows/deploy.yml', 'utf8');
    const steps = workflow.split(/\n      - name: /).slice(1);
    const gateSteps = steps.filter((step) => /npm run deploy:gate\b|deploy:contract -- --confirm/.test(step));
    assert.ok(gateSteps.length >= 2, 'the workflow must run the gate step and the --confirm deploy step');
    for (const step of gateSteps) {
      const name = step.split('\n')[0] ?? 'unknown step';
      assert.ok(
        step.includes('SUPABASE_URL: ${{ secrets.SUPABASE_URL }}'),
        `the workflow step "${name}" runs the gate and must pass SUPABASE_URL`,
      );
      assert.ok(
        step.includes('SUPABASE_SERVICE_KEY: ${{ secrets.SUPABASE_SERVICE_KEY }}'),
        `the workflow step "${name}" runs the gate and must pass SUPABASE_SERVICE_KEY`,
      );
      assert.ok(
        step.includes('DEPLOY_GATE_STAGE_JSON: ${{ vars.DEPLOY_GATE_STAGE_JSON }}'),
        `the workflow step "${name}" runs the gate and must pass DEPLOY_GATE_STAGE_JSON`,
      );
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
