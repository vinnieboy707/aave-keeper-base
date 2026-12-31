// PURPOSE: Pure rules for the one deploy process gate.
/**
 * Pure rules for the one deploy process gate.
 *
 * A deploy passes only when five agents pass, one for each required part:
 *
 *   1. `npm run verify` exited 0;
 *   2. real-state proof exists, is fresh and names its chain, block, source,
 *      value and read time in UTC and California time;
 *   3. a completed_stages row exists with id, stage, piece, evidence, source
 *      and completed_at;
 *   4. every deploy path has an exact rollback command in docs/ROLLBACK.md;
 *   5. the deploy workflow and script use this one gate.
 *
 * Every agent report must be present (five of five) and every report must pass.
 * A missing report, a failed report or a duplicate report is a refusal. The
 * pure rules keep the refusals testable without an RPC, a filesystem or a key.
 */
import { parseRollbackRows } from './rollback-lines.mjs';

export const DEPLOY_GATE_AGENTS = Object.freeze([
  { id: '124e55c4', role: 'verify' },
  { id: 'e1d2386b', role: 'real-state-proof' },
  { id: 'bd229a74', role: 'completed-stage' },
  { id: 'c0b40c0e', role: 'rollback-line' },
  { id: '76c1c65c', role: 'deploy-process' },
] as const);

export type DeployGateAgentId = (typeof DEPLOY_GATE_AGENTS)[number]['id'];
export type DeployGateAgentRole = (typeof DEPLOY_GATE_AGENTS)[number]['role'];

export const DEPLOY_GATE_PATHS = Object.freeze(['scripts/deploy.ts', '.github/workflows/deploy.yml'] as const);
export const DEPLOY_GATE_AGENT_COUNT = 5;
export const MAX_REAL_STATE_PROOF_AGE_MS = 30 * 60 * 1000;
export const MAX_COMPLETED_STAGE_AGE_MS = 30 * 60 * 1000;

export interface RealStateProof {
  ok?: boolean;
  chainId?: number;
  block?: number;
  source?: string;
  value?: string;
  readUtc?: string;
  readPt?: string;
}

export interface CompletedStageRow {
  id?: number | string;
  stage?: string;
  piece?: string;
  repo?: string;
  evidence?: string;
  source?: string;
  completed_at?: string;
}

export interface AgentPass {
  id: string;
  role: string;
  pass: boolean;
  value: string;
  source: string;
  readUtc: string;
  readPt: string;
}

export interface DeployGateInput {
  expectedChainId?: number;
  verifyExitCode?: number;
  realStateProof?: RealStateProof;
  completedStage?: CompletedStageRow;
  rollbackDoc?: string;
  rollbackPaths?: readonly string[];
  agentPasses?: readonly AgentPass[];
  nowMs?: number;
  maxProofAgeMs?: number;
  maxStageAgeMs?: number;
}

export interface DeployGateResult {
  ok: boolean;
  problems: string[];
  agentsReported: number;
}

const nonEmpty = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '';
const finitePositive = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0;
const PT_TIME = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} (PST|PDT)$/;

function validDate(value: string): number | undefined {
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

/**
 * Check every deploy gate rule. Returns every problem in one pass so one run
 * shows all missing parts, not only the first.
 */
export function evaluateDeployGate(input: DeployGateInput): DeployGateResult {
  const problems: string[] = [];
  const nowMs = input.nowMs ?? Date.now();
  const expectedChainId = input.expectedChainId;
  if (!Number.isSafeInteger(expectedChainId) || (expectedChainId ?? 0) <= 0) {
    problems.push('chain: MISSING_VALUE CHAIN_ID is required to check the real-state proof');
  }

  // 1. Verify exit 0.
  if (input.verifyExitCode === undefined) {
    problems.push('verify: MISSING_VALUE verify exit code is missing — npm run verify must exit 0');
  } else if (input.verifyExitCode !== 0) {
    problems.push(`verify: exit code ${String(input.verifyExitCode)}, expected 0 — npm run verify must exit 0`);
  }

  // 2. Real-state proof.
  const proof = input.realStateProof;
  if (proof === undefined || proof === null) {
    problems.push('real-state proof: MISSING_VALUE no real-state proof supplied');
  } else {
    if (proof.ok !== true) problems.push('real-state proof: FAILED the proof says ok is not true');
    if (!finitePositive(proof.chainId)) {
      problems.push(`real-state proof: MISSING_VALUE chainId is ${String(proof.chainId)}`);
    } else if (expectedChainId !== undefined && proof.chainId !== expectedChainId) {
      problems.push(
        `real-state proof: CHAIN_ID proof chain id ${String(proof.chainId)} does not equal CHAIN_ID ${String(expectedChainId)}`,
      );
    }
    if (!finitePositive(proof.block)) {
      problems.push(`real-state proof: MISSING_VALUE block is ${String(proof.block)}`);
    }
    if (!nonEmpty(proof.source)) problems.push('real-state proof: MISSING_VALUE source is missing');
    if (!nonEmpty(proof.value)) problems.push('real-state proof: MISSING_VALUE value is missing');
    if (!nonEmpty(proof.readUtc)) {
      problems.push('real-state proof: MISSING_VALUE read_utc is missing');
    } else {
      const readMs = validDate(proof.readUtc);
      if (readMs === undefined) {
        problems.push(`real-state proof: MISSING_VALUE read_utc "${proof.readUtc}" is not a date`);
      } else {
        const maxAge = input.maxProofAgeMs ?? MAX_REAL_STATE_PROOF_AGE_MS;
        if (nowMs - readMs > maxAge) {
          problems.push(
            `real-state proof: STALE read_utc ${proof.readUtc} is older than ${String(Math.round(maxAge / 1000))} seconds`,
          );
        } else if (readMs - nowMs > 60_000) {
          problems.push(`real-state proof: MISSING_VALUE read_utc ${proof.readUtc} is in the future`);
        }
      }
    }
    if (!nonEmpty(proof.readPt) || !PT_TIME.test(proof.readPt)) {
      problems.push('real-state proof: MISSING_VALUE read_pt is missing or not "YYYY-MM-DD HH:MM:SS PST|PDT"');
    }
  }

  // 3. Completed stages row.
  const stage = input.completedStage;
  if (stage === undefined || stage === null) {
    problems.push('completed_stages: MISSING_VALUE no completed_stages row supplied');
  } else {
    if (stage.id === undefined || stage.id === null || String(stage.id).trim() === '') {
      problems.push('completed_stages: MISSING_VALUE id is missing');
    }
    for (const field of ['stage', 'piece', 'evidence', 'source', 'completed_at'] as const) {
      if (!nonEmpty(stage[field])) problems.push(`completed_stages: MISSING_VALUE ${field} is missing`);
    }
    if (nonEmpty(stage.completed_at)) {
      const completedMs = validDate(stage.completed_at);
      if (completedMs === undefined) {
        problems.push(`completed_stages: MISSING_VALUE completed_at "${stage.completed_at}" is not a date`);
      } else {
        const maxStageAge = input.maxStageAgeMs ?? MAX_COMPLETED_STAGE_AGE_MS;
        if (nowMs - completedMs > maxStageAge) {
          problems.push(
            `completed_stages: STALE completed_at ${stage.completed_at} is older than ${String(Math.round(maxStageAge / 1000))} seconds — record a fresh public.completed_stages row, write state/deploy-gate-stage.json, then rerun npm run deploy:gate`,
          );
        } else if (completedMs - nowMs > 60_000) {
          problems.push(`completed_stages: MISSING_VALUE completed_at ${stage.completed_at} is in the future`);
        }
      }
    }
  }

  // 4. Rollback line for every deploy path.
  if (!nonEmpty(input.rollbackDoc)) {
    problems.push('rollback line: MISSING_VALUE docs/ROLLBACK.md text is missing');
  } else {
    const rows = parseRollbackRows(input.rollbackDoc);
    const paths = input.rollbackPaths ?? DEPLOY_GATE_PATHS;
    for (const path of paths) {
      const row = rows.get(path);
      if (row === undefined) {
        problems.push(`rollback line: MISSING_VALUE deploy path ${path} has no row in docs/ROLLBACK.md`);
      } else if (!nonEmpty(row.command)) {
        problems.push(`rollback line: MISSING_VALUE deploy path ${path} has no exact rollback command in backticks`);
      }
    }
  }

  // 5. Five agent passes: five of five report, each with the right role and pass.
  const reports = Array.isArray(input.agentPasses) ? input.agentPasses : [];
  const reportedIds = new Set(reports.map((report) => report.id));
  let agentsReported = 0;
  for (const agent of DEPLOY_GATE_AGENTS) {
    const matching = reports.filter((report) => report.id === agent.id);
    if (matching.length === 0) {
      problems.push(
        `five agent passes: fewer than five reported (${String(agentsReported)} of ${String(DEPLOY_GATE_AGENT_COUNT)}) — missing agent ${agent.id} (${agent.role})`,
      );
      continue;
    }
    if (matching.length > 1) {
      problems.push(`five agent passes: agent ${agent.id} reported ${String(matching.length)} times, expected once`);
    }
    const report = matching[0];
    if (report === undefined) {
      problems.push(`five agent passes: agent ${agent.id} (${agent.role}) has no report`);
      continue;
    }
    agentsReported += 1;
    if (report.role !== agent.role) {
      problems.push(`five agent passes: agent ${agent.id} reported role ${report.role}, expected ${agent.role}`);
    }
    if (report.pass !== true) {
      problems.push(`five agent passes: agent ${agent.id} (${agent.role}) FAILED: ${report.value}`);
      continue;
    }
    if (!nonEmpty(report.value)) problems.push(`five agent passes: agent ${agent.id} (${agent.role}) has no value`);
    if (!nonEmpty(report.source)) problems.push(`five agent passes: agent ${agent.id} (${agent.role}) has no source`);
    if (!nonEmpty(report.readUtc) || validDate(report.readUtc) === undefined) {
      problems.push(`five agent passes: agent ${agent.id} (${agent.role}) has no valid readUtc`);
    }
  }
  for (const report of reports) {
    if (!DEPLOY_GATE_AGENTS.some((agent) => agent.id === report.id)) {
      problems.push(`five agent passes: unknown agent ${String(report.id)} reported`);
    }
  }
  const uniqueReported = [...reportedIds].filter((id) => DEPLOY_GATE_AGENTS.some((agent) => agent.id === id)).length;
  if (uniqueReported < DEPLOY_GATE_AGENT_COUNT) {
    problems.push(`five agent passes: ${String(uniqueReported)} of ${String(DEPLOY_GATE_AGENT_COUNT)} agents reported`);
  }

  return { ok: problems.length === 0, problems, agentsReported };
}
