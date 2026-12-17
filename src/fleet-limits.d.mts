export interface FleetLimits {
  readonly maxAgents: number;
  readonly maxMessagesPerHour: number;
  readonly maxMessagesPerAgentPerHour: number;
  readonly maxSendsPerMinute: number;
  readonly maxRunningChats: number;
  readonly maxImmediateAgents: number;
  readonly minMainQueueAgents: number;
  readonly hourMs: number;
  readonly minuteMs: number;
  readonly rotation: readonly string[];
}

export interface FleetCounts {
  agents: number;
  messagesLastHour: number;
  messagesPerAgent: Record<string, number>;
  maxMessagesForOneAgent: number;
  sendsLastMinuteMax: number;
  running: number;
  immediate: number;
  main: number;
}

export interface FleetCheckResult {
  ok: boolean;
  violations: string[];
  counts: FleetCounts;
}

export const FLEET_LIMITS: FleetLimits;
export function checkFleetLimits(state: unknown, now?: number): FleetCheckResult;
