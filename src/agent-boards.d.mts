export type BoardStatus = 'accepted' | 'working' | 'needs_help' | 'needs_approval' | 'done' | 'refused';

export interface BoardRow {
  tier?: number;
  agent: string;
  task: string;
  status: BoardStatus | string;
  message: string;
  at: string;
  question?: string;
  reason?: string;
  closesRefusal?: boolean;
}

export interface BoardLink {
  next?: string;
  previous?: string;
  sees?: string[];
}

export interface Board {
  tier: number;
  id: string;
  name: string;
  overseer: string;
  links?: BoardLink;
  approvalRequired?: boolean;
  closesRefusals?: boolean;
  rows: BoardRow[];
}

export interface BoardDecision {
  task: string;
  tier: number;
  by: string;
  outcome: 'approved' | 'refused';
  reason: string;
  at: string;
}

export interface BoardClosure {
  task: string;
  tier: number;
  by: string;
  message: string;
  at: string;
}

export interface BoardStore {
  version: number;
  store?: string;
  boards: Board[];
  decisions?: BoardDecision[];
  closures?: BoardClosure[];
}

export interface BoardView {
  tier: number;
  id?: string;
  name?: string;
  overseer?: string;
  boards?: Array<{ tier: number; id: string; name: string; overseer: string; rows: BoardRow[] }>;
  rows?: BoardRow[];
  open: BoardRow[];
  decisions: BoardDecision[];
  refusals?: BoardDecision[];
  closures?: BoardClosure[];
}

export interface RowInput {
  tier: number;
  agent: string;
  task: string;
  status: BoardStatus | string;
  message: string;
  at?: string;
  question?: string;
  reason?: string;
}

export interface StartInput {
  tier: number;
  agent: string;
  task: string;
  message: string;
  at?: string;
}

export interface NeedsHelpInput {
  tier: number;
  agent: string;
  task: string;
  question: string;
  message: string;
  at?: string;
}

export interface EscalateInput {
  tier: number;
  agent: string;
  task: string;
  question: string;
  at?: string;
}

export interface DecideInput {
  task: string;
  by: string;
  outcome: 'approved' | 'refused' | string;
  reason: string;
  at?: string;
}

export interface VpActInput {
  agent: string;
  task: string;
  status: BoardStatus | string;
  message: string;
  question?: string;
  at?: string;
}

export interface CloseRefusalInput {
  task: string;
  by: string;
  message: string;
  at?: string;
}

export const BOARD_TIERS: readonly number[];
export const BOARD_STATUSES: readonly string[];
export const TIER_ROLES: Readonly<Record<number, { overseer: string; title: string; duty: string }>>;
export function freshStore(): BoardStore;
export function validateBoards(store: unknown, agentsText?: string): string[];
export function openRows(store: BoardStore, tier: number): BoardRow[];
export function describeBoard(store: BoardStore, tier: number): BoardView;
export function postRow(store: BoardStore, input: RowInput): BoardRow;
export function startTask(store: BoardStore, input: StartInput): BoardRow;
export function postNeedsHelp(store: BoardStore, input: NeedsHelpInput): BoardRow;
export function escalate(store: BoardStore, input: EscalateInput): { tier1: BoardRow; tier2: BoardRow };
export function decide(store: BoardStore, input: DecideInput): BoardDecision;
export function actAsVp(store: BoardStore, input: VpActInput): BoardRow;
export function closeRefusal(store: BoardStore, input: CloseRefusalInput): BoardClosure;
