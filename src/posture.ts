// PURPOSE: Posture drift monitor: re-check every gate and keep a peak score.
/**
 * Posture drift monitor: re-check every gate and keep a peak score.
 *
 * A gate is one passed check, policy test or policy guard. The score is the
 * number of passed gates. Posture can only rise: a score at or above the peak
 * sets a new peak. A score below the peak returns a drop with the cause, an
 * alert record and the ordered self-repair ladder to climb. A merge or deploy
 * whose projected score is below the peak is refused.
 */
export interface GateResult {
  id: string;
  passed: boolean;
  detail?: string;
}

export interface PostureState {
  peak: number;
  gates: Record<string, boolean>;
  updatedAt: string;
  lastDrop?: { at: string; from: number; to: number; failed: string[]; received: boolean; cause: string };
}

export interface PostureEvaluation {
  state: PostureState;
  score: number;
  drop: boolean;
  alert?: { at: string; from: number; to: number; failed: string[]; message: string };
  repairLadder: string[];
  received: boolean;
}

export const SELF_REPAIR_LADDER = [
  '1. stop: refuse any merge or deploy while the score is below the peak',
  '2. inspect: read the failed gate detail and the latest audit row',
  '3. restore: fix the failed gate in a scratch copy and prove it red then green',
  '4. recheck: run npm run check:posture and confirm the score is back at the peak',
  '5. escalate: if the gate is still red, alert Chenzo with the failed gate id and detail',
] as const;

export function scoreGates(gates: readonly GateResult[]): { score: number; failed: GateResult[] } {
  const failed = gates.filter((gate) => !gate.passed);
  return { score: gates.length - failed.length, failed };
}

export function initialState(at: string): PostureState {
  return { peak: 0, gates: {}, updatedAt: at };
}

/** Applies a new gate result set. A drop below peak never lowers the peak. */
export function evaluatePosture(state: PostureState, gates: readonly GateResult[], at: string): PostureEvaluation {
  const { score, failed } = scoreGates(gates);
  const failedIds = failed.map((gate) => gate.id);
  const gateMap = Object.fromEntries(gates.map((gate) => [gate.id, gate.passed]));
  if (score < state.peak) {
    const cause = failed.length > 0
      ? `score ${score} is below peak ${state.peak}; failed gates: ${failedIds.join(', ')}`
      : `score ${score} is below peak ${state.peak}`;
    const alert = {
      at,
      from: state.peak,
      to: score,
      failed: failedIds,
      message: `POSTURE DROP: ${cause}`,
    };
    return {
      state: { ...state, gates: gateMap, updatedAt: at, lastDrop: { ...alert, received: true, cause } },
      score,
      drop: true,
      alert,
      repairLadder: [...SELF_REPAIR_LADDER],
      received: true,
    };
  }
  return {
    state: { peak: score, gates: gateMap, updatedAt: at, lastDrop: state.lastDrop },
    score,
    drop: false,
    repairLadder: [],
    received: false,
  };
}

/** A merge or deploy is refused when its projected score is below the recorded peak. */
export function refuseIfLower(state: PostureState, candidateScore: number, action: 'merge' | 'deploy'): { refused: boolean; reason?: string } {
  if (candidateScore < state.peak) {
    return { refused: true, reason: `REFUSED ${action}: projected score ${candidateScore} is below posture peak ${state.peak}` };
  }
  return { refused: false };
}
