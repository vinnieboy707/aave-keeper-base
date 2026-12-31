// PURPOSE: The push lane: one socket, the Aave Pool's five events, and the rule that a.
/**
 * The push lane: one socket, the Aave Pool's five events, and the rule that a
 * dead socket is never read as "no opportunities".
 *
 * A poll asks "did anything change?" on a clock and pays for every tick. A push
 * says what changed, when it changed. This module holds the vocabulary and the
 * judgement; `src/triggers.ts` holds the socket.
 *
 * Four laws, and each one is a test in `tests/push-lane.test.ts`:
 *
 * 1. **Five events, named.** `Borrow`, `Repay`, `Withdraw`, `LiquidationCall`
 *    and `Supply` on the pool are the only pool logs this lane decodes. One
 *    `logs` subscription carries all five as one topic filter, so the socket is
 *    opened once and fanned out. A log whose topic is not one of the five is
 *    refused by name, never decoded as a liquidation: a `Borrow` read as
 *    `LiquidationCall` is a false "a rival took this account".
 * 2. **The account is the one whose position changed.** `Borrow` and `Supply`
 *    name it in `onBehalfOf`; `Repay`, `Withdraw` and `LiquidationCall` name it
 *    in `user`. The caller of a `Borrow` is not the debtor, so using `user`
 *    there would read a stranger's position.
 * 3. **Silence is a failure, not a quiet market.** A frame older than
 *    `silenceMs` makes the lane blind. A blind lane has no head, no event and no
 *    opinion, and `watchStatus` marks the pass `FAILED`; it can never produce the
 *    line a quiet market produces.
 * 4. **No signer, no send.** This module has no key, no wallet and no
 *    transaction call, and it is scanned by `tests/webhook.test.ts` with the same
 *    rule as `src/webhook.ts`: the report path cannot become a way to trade.
 */
import { decodeEventLog, parseAbiItem, toEventSelector, type Address, type Hex } from 'viem';

/** The five Aave V3 Pool events the keeper reacts to. */
export const POOL_EVENTS = ['Borrow', 'Repay', 'Withdraw', 'LiquidationCall', 'Supply'] as const;

export type PoolEventName = (typeof POOL_EVENTS)[number];

/**
 * The exact Aave V3 signatures. `indexed` matters: the account is a topic, so
 * the filter and the decode agree on which topic it is.
 */
export const poolEventAbi = {
  Borrow: parseAbiItem(
    'event Borrow(address indexed reserve, address user, address indexed onBehalfOf, uint256 amount, uint8 interestRateMode, uint256 borrowRate, uint16 indexed referralCode)',
  ),
  Repay: parseAbiItem(
    'event Repay(address indexed reserve, address indexed user, address indexed repayer, uint256 amount, bool useATokens)',
  ),
  Withdraw: parseAbiItem(
    'event Withdraw(address indexed reserve, address indexed user, address indexed to, uint256 amount)',
  ),
  LiquidationCall: parseAbiItem(
    'event LiquidationCall(address indexed collateralAsset, address indexed debtAsset, address indexed user, uint256 debtToCover, uint256 liquidatedCollateralAmount, address liquidator, bool receiveAToken)',
  ),
  // The real Aave V3 Pool Supply event indexes reserve, onBehalfOf and
  // referralCode; `user` and `amount` are the 64 bytes of data. A live mainnet
  // log at block 26,642,418 has 4 topics and 64 bytes of data: reading it with
  // `user` indexed put the zero referral topic in the account slot and tried to
  // decode the user address as the uint256 amount. That refused the log with
  // "Number 500000000000000000n is not in safe integer range" and pushed the
  // zero address for the log that happened to decode.
  Supply: parseAbiItem(
    'event Supply(address indexed reserve, address user, address indexed onBehalfOf, uint256 amount, uint16 indexed referralCode)',
  ),
} as const;

/** The topic-0 of each event, lowercased, one entry per name. */
export function poolEventTopics(): Hex[] {
  return POOL_EVENTS.map((name) => toEventSelector(poolEventAbi[name]));
}

/** The event name a topic-0 names, or `undefined` when it is not one of the five. */
export function poolEventName(topic: string | undefined): PoolEventName | undefined {
  if (topic === undefined) return undefined;
  const wanted = topic.toLowerCase();
  for (const name of POOL_EVENTS) {
    if (toEventSelector(poolEventAbi[name]).toLowerCase() === wanted) return name;
  }
  return undefined;
}

/** One decoded pool event: which event, and whose position moved. */
export interface PoolEvent {
  kind: PoolEventName;
  /** The account whose position changed. */
  user: Address;
  /** The block the log was mined in. */
  block: number;
  txHash: Hex | null;
}

/** A log as the socket delivers it: topics, data, and where it landed. */
export interface PoolLog {
  address: Address;
  topics: Hex[];
  data: Hex;
  transactionHash?: Hex | null;
  blockNumber?: Hex | null;
}

export type PoolEventRead =
  | { ok: true; event: PoolEvent }
  | { ok: false; code: 'not_a_pool_event' | 'undecodable'; detail: string };

/**
 * Reads one pool log as one of the five events, or refuses it by name.
 *
 * A refusal is not an error to swallow: the caller logs it with the topic it did
 * not recognise, so a new pool event is a line in the log and not a crash in a
 * `void`-ed promise.
 */
export function readPoolEvent(log: PoolLog): PoolEventRead {
  const name = poolEventName(log.topics[0]);
  if (name === undefined) {
    return {
      ok: false,
      code: 'not_a_pool_event',
      detail: `topic ${log.topics[0] ?? '(none)'} is not one of ${POOL_EVENTS.join(', ')}`,
    };
  }
  let decoded: unknown;
  try {
    decoded = decodeEventLog({
      abi: [poolEventAbi[name]],
      eventName: name,
      topics: log.topics as [Hex, ...Hex[]],
      data: log.data,
    });
  } catch (err) {
    return {
      ok: false,
      code: 'undecodable',
      detail: `${name} could not be decoded: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`,
    };
  }
  const args = (decoded as { args?: Record<string, unknown> }).args ?? {};
  // The debt owner, not the caller: a Borrow's `user` is the router that ran it.
  const account = (name === 'Borrow' || name === 'Supply' ? args.onBehalfOf : args.user) as
    | Address
    | undefined;
  if (account === undefined) {
    return { ok: false, code: 'undecodable', detail: `${name} has no account field` };
  }
  const block = log.blockNumber === undefined || log.blockNumber === null ? 0 : Number(BigInt(log.blockNumber));
  if (block === 0) {
    return { ok: false, code: 'undecodable', detail: `${name} carries no block number, so it cannot be placed` };
  }
  return {
    ok: true,
    event: { kind: name, user: account, block, txHash: log.transactionHash ?? null },
  };
}

/** The keeper's slow floor while the socket is healthy: 120 reads an hour, not 36,000. */
export const PUSH_FLOOR_MS = 2_000;

/** A request on the same socket often enough that silence is evidence. */
export const PUSH_HEARTBEAT_MS = 15_000;

/** No frame for this long means the socket is dead, whatever it says it is. */
export const PUSH_SILENCE_MS = 45_000;

/** Where the lane stands. `off` is a choice; `blind` is a failure. */
export type PushState = 'live' | 'degraded' | 'blind' | 'off';

export interface PushHealth {
  state: PushState;
  connected: boolean;
  /** Milliseconds since the last frame, or `null` when no frame ever arrived. */
  lastFrameAgeMs: number | null;
  heads: number;
  events: number;
  reconnects: number;
  /** Heads that arrived while a read was in flight and were folded into the newest. */
  coalesced: number;
  line: string;
}

/**
 * Why the watch cannot see, or `undefined` when it can.
 *
 * Only a lane that claimed to be delivering and then went quiet is blind. That
 * distinction is the point: a lane that is off, starting or reconnecting leaves
 * the timer path running at its full rate, so the keeper is watching, just more
 * expensively. A lane that was live and has stopped framing is the one case
 * where nothing is watching at head cadence, and it is a failure.
 *
 * `live` is not enough on its own either: the age of the last frame is the fact
 * that decides, so a hung connection cannot pass as a working one.
 */
export function pushBlindness(input: {
  state: PushState;
  lastFrameAgeMs: number | null;
  silenceMs?: number;
}): string | undefined {
  const silence = input.silenceMs ?? PUSH_SILENCE_MS;
  if (input.state === 'blind') {
    const age = input.lastFrameAgeMs === null ? 'no frame has ever arrived' : `no frame for ${input.lastFrameAgeMs} ms`;
    return `${age}, past the ${silence} ms limit, so the push lane is dead`;
  }
  if (input.state === 'live' && input.lastFrameAgeMs !== null && input.lastFrameAgeMs > silence) {
    return `no frame for ${input.lastFrameAgeMs} ms, past the ${silence} ms limit, so the socket is dead`;
  }
  return undefined;
}

export interface WatchStatus {
  status: 'ok' | 'FAILED';
  line: string;
}

/**
 * What one pass may say about the market.
 *
 * A blind watch and a quiet market must never produce the same line, because
 * "nothing is liquidatable" is the one sentence this keeper must never say when
 * it could not look.
 */
export function watchStatus(input: {
  blind: string | undefined;
  checked: number;
  liquidatable: number;
}): WatchStatus {
  if (input.blind !== undefined) {
    return {
      status: 'FAILED',
      line: `watch BLIND: ${input.blind}. This pass read ${input.checked} account(s) and is not evidence of ${input.liquidatable} opportunity(s) or of none`,
    };
  }
  return {
    status: 'ok',
    line: `watch ok: ${input.checked} account(s) read, ${input.liquidatable} liquidatable`,
  };
}
