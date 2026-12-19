export interface StrictProblemsResult {
  problems: number | undefined;
  reason: string;
}

export interface ProofCountsResult {
  statedWord: string | undefined;
  stated: number | undefined;
  rows: number;
  matches: boolean;
  reason: string;
}

export interface GateCheckResult {
  ok: boolean;
  value: string;
}

export interface GateLine {
  status: 'PASS' | 'FAIL';
  label: string;
  value: string;
  source: string;
  readAt: Date;
}

export interface GateSummary {
  pass: number;
  fail: number;
  total: number;
  exitCode: number;
}

export function parseStrictProblems(output: string): StrictProblemsResult;
export function proofWordToNumber(word: string): number | undefined;
export function parseProofCounts(proofText: string): ProofCountsResult;
export function webhookStatus(env: NodeJS.ProcessEnv): GateCheckResult;
export function signerStatus(env: NodeJS.ProcessEnv, chainOperator: string | undefined): GateCheckResult;
export function addressMatch(actual: string | undefined, expected: string, envValue: string | undefined): GateCheckResult;
export function operatorBalanceStatus(balanceWei: bigint | undefined): GateCheckResult;
export function verifyFailureReason(output: string): string;
export function summarizeGate(lines: readonly GateLine[]): GateSummary;
