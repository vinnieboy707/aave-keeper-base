// PURPOSE: Reserve holdings for one address, read from the Aave pool itself.
/**
 * Reserve holdings for one address, read from the Aave pool itself.
 *
 * Walking `Pool.getReservesList()` instead of a hardcoded token list means a
 * reserve that becomes profit, or a token that arrives by mistake, is reported
 * without a code change. Both `npm run balance` and `npm run preflight` use this
 * one reader, so the two commands cannot disagree about what a wallet holds.
 *
 * A wallet with 15 reserves used to cost 45+ separate requests (balance, symbol
 * and decimals per reserve). Now one Multicall3 `eth_call` asks for every
 * reserve's three answers at one pinned block, in chunks of at most
 * `HOLDINGS_BATCH_RESERVES` reserves. A failed aggregate falls back to the
 * individual calls; a failed balance is a failed read, never a zero holding.
 */
import { decodeFunctionResult, encodeFunctionData, parseAbi, type Address, type Hex } from 'viem';
import type { HoldingToken } from './balance-report.js';
import { log } from './logger.js';
import { readMulticall3, type MulticallCall, type MulticallRow } from './oracle-batch.js';

/** Reserves per Multicall3 request; 3 calls ride per reserve, so 300 calls max. */
export const HOLDINGS_BATCH_RESERVES = 100;

/**
 * The one method this reader uses, plus the optional call shape that lets the
 * same reader batch through Multicall3.
 *
 * A chain-specific client (`createPublicClient({ chain: base })`) is not
 * assignable to the bare `PublicClient` type, because the chain changes the
 * decoded block shape. This helper needs `readContract` and nothing else, so it
 * asks for that instead of a client type it would have to fight.
 */
export interface ContractReader {
  readContract(args: {
    address: Address;
    abi: readonly unknown[];
    functionName: string;
    args?: readonly unknown[];
    blockNumber?: bigint;
  }): Promise<unknown>;
  call?(args: { to: Address; data: Hex; blockNumber?: bigint }): Promise<{ data?: Hex }>;
  getBlockNumber?(): Promise<bigint>;
}

const POOL = parseAbi(['function getReservesList() view returns (address[])']);
const ERC20 = parseAbi([
  'function symbol() view returns (string)',
  'function decimals() view returns (uint8)',
  'function balanceOf(address) view returns (uint256)',
]);

export interface ReserveHoldings {
  /** Size of the pool's reserve list, whether or not this owner holds any. */
  reserveCount: number;
  /** Only the non-zero balances, in reserve order. */
  tokens: HoldingToken[];
}

function firstLine(err: unknown): string {
  return err instanceof Error ? (err.message.split('\n')[0] ?? String(err)) : String(err);
}

function atArg(blockNumber: bigint | undefined): { blockNumber?: bigint } {
  return blockNumber === undefined ? {} : { blockNumber };
}

async function readOneReserve(
  client: ContractReader,
  token: Address,
  owner: Address,
  blockNumber?: bigint,
): Promise<HoldingToken | undefined> {
  const amount = (await client.readContract({
    address: token,
    abi: ERC20,
    functionName: 'balanceOf',
    args: [owner],
    ...atArg(blockNumber),
  })) as bigint;
  if (amount === 0n) return undefined;

  // A reserve whose symbol cannot be read still reports its amount: hiding a
  // balance because a metadata call failed is the original INC-001 bug.
  let symbol: string = token.slice(0, 8);
  let decimals = 18;
  try {
    symbol = (await client.readContract({
      address: token,
      abi: ERC20,
      functionName: 'symbol',
      ...atArg(blockNumber),
    })) as string;
    decimals = Number(
      await client.readContract({
        address: token,
        abi: ERC20,
        functionName: 'decimals',
        ...atArg(blockNumber),
      }),
    );
    // strict: metadata is display-only; a failed call keeps the address label and 18 decimals so the balance is still reported (INC-001)
  } catch { /* strict: best-effort cleanup; failure is intentionally ignored (reviewed 2026-12-31) */ 
    /* keep the address label and 18 decimals rather than hide a balance */
  }
  return { symbol, amount, decimals };
}

async function readIndividual(
  client: ContractReader,
  reserves: readonly Address[],
  owner: Address,
  blockNumber?: bigint,
): Promise<HoldingToken[]> {
  const tokens: HoldingToken[] = [];
  for (const token of reserves) {
    const holding = await readOneReserve(client, token, owner, blockNumber);
    if (holding !== undefined) tokens.push(holding);
  }
  return tokens;
}

async function readChunk(
  client: ContractReader,
  call: NonNullable<ContractReader['call']>,
  reserves: readonly Address[],
  owner: Address,
  blockNumber: bigint | undefined,
  blockLabel: string,
): Promise<HoldingToken[]> {
  const calls: MulticallCall[] = [];
  for (const token of reserves) {
    calls.push({
      target: token,
      allowFailure: true,
      callData: encodeFunctionData({ abi: ERC20, functionName: 'balanceOf', args: [owner] }),
    });
    calls.push({
      target: token,
      allowFailure: true,
      callData: encodeFunctionData({ abi: ERC20, functionName: 'symbol', args: [] }),
    });
    calls.push({
      target: token,
      allowFailure: true,
      callData: encodeFunctionData({ abi: ERC20, functionName: 'decimals', args: [] }),
    });
  }

  let rows: readonly MulticallRow[];
  try {
    rows = await readMulticall3({
      client: { call: (args) => call(args) },
      calls,
      ...atArg(blockNumber),
    });
  } catch (err) {
    log.warn(
      `holdings multicall3 FAILED at block ${blockLabel} (${firstLine(err)}); ` +
        `falling back to ${reserves.length} separate reserve read(s)`,
    );
    return readIndividual(client, reserves, owner, blockNumber);
  }

  const tokens: HoldingToken[] = [];
  for (const [index, token] of reserves.entries()) {
    const base = index * 3;
    const balanceRow = rows[base];
    let amount: bigint;
    if (balanceRow !== undefined && balanceRow.success) {
      try {
        amount = decodeFunctionResult({
          abi: ERC20,
          functionName: 'balanceOf',
          data: balanceRow.returnData,
        }) as bigint;
      } catch (err) {
        log.warn(`holdings balance decode FAILED for ${token}: ${firstLine(err)}; reading it alone`);
        amount = (await client.readContract({
          address: token,
          abi: ERC20,
          functionName: 'balanceOf',
          args: [owner],
          ...atArg(blockNumber),
        })) as bigint;
      }
    } else {
      // A failed row is a failed read, not zero: read it alone, and let a
      // second failure stop the whole holdings read.
      amount = (await client.readContract({
        address: token,
        abi: ERC20,
        functionName: 'balanceOf',
        args: [owner],
        ...atArg(blockNumber),
      })) as bigint;
    }
    if (amount === 0n) continue;

    let symbol: string = token.slice(0, 8);
    let decimals = 18;
    const symbolRow = rows[base + 1];
    const decimalsRow = rows[base + 2];
    let decodedSymbol: string | undefined;
    if (symbolRow !== undefined && symbolRow.success) {
      try {
        decodedSymbol = decodeFunctionResult({
          abi: ERC20,
          functionName: 'symbol',
          data: symbolRow.returnData,
        }) as string;
      } catch (err) {
        log.warn(`holdings symbol decode FAILED for ${token}: ${firstLine(err)}; reading it alone`);
        decodedSymbol = undefined;
      }
    }
    if (decodedSymbol === undefined) {
      // Keep the old rule: a failed symbol read leaves the address label and 18
      // decimals, and still reports the balance.
      try {
        symbol = (await client.readContract({
          address: token,
          abi: ERC20,
          functionName: 'symbol',
          ...atArg(blockNumber),
        })) as string;
        decimals = Number(
          await client.readContract({
            address: token,
            abi: ERC20,
            functionName: 'decimals',
            ...atArg(blockNumber),
          }),
        );
      } catch (err) {
        log.warn(`holdings metadata FAILED for ${token}: ${firstLine(err)}; keeping the address label and 18 decimals`);
      }
    } else {
      symbol = decodedSymbol;
      let decodedDecimals: number | undefined;
      if (decimalsRow !== undefined && decimalsRow.success) {
        try {
          decodedDecimals = Number(
            decodeFunctionResult({
              abi: ERC20,
              functionName: 'decimals',
              data: decimalsRow.returnData,
            }) as number,
          );
        } catch (err) {
          log.warn(`holdings decimals decode FAILED for ${token}: ${firstLine(err)}; reading it alone`);
          decodedDecimals = undefined;
        }
      }
      if (decodedDecimals === undefined) {
        try {
          decodedDecimals = Number(
            await client.readContract({
              address: token,
              abi: ERC20,
              functionName: 'decimals',
              ...atArg(blockNumber),
            }),
          );
        } catch (err) {
          log.warn(`holdings decimals FAILED for ${token}: ${firstLine(err)}; keeping 18 decimals`);
          decodedDecimals = undefined;
        }
      }
      if (decodedDecimals !== undefined) decimals = decodedDecimals;
    }
    tokens.push({ symbol, amount, decimals });
  }
  return tokens;
}

export async function readReserveHoldings(
  client: ContractReader,
  pool: Address,
  owner: Address,
): Promise<ReserveHoldings> {
  const reserves = (await client.readContract({
    address: pool,
    abi: POOL,
    functionName: 'getReservesList',
  })) as readonly Address[];
  if (reserves.length === 0) return { reserveCount: 0, tokens: [] };

  if (client.call === undefined) {
    return { reserveCount: reserves.length, tokens: await readIndividual(client, reserves, owner) };
  }

  let blockNumber: bigint | undefined;
  if (client.getBlockNumber !== undefined) {
    try {
      blockNumber = await client.getBlockNumber();
    } catch (err) {
      log.warn(
        `holdings block number read FAILED (${firstLine(err)}); ` +
          `falling back to ${reserves.length} separate reserve read(s)`,
      );
      return { reserveCount: reserves.length, tokens: await readIndividual(client, reserves, owner) };
    }
  }
  const blockLabel = blockNumber === undefined ? 'latest' : blockNumber.toString();
  const call = client.call.bind(client);
  const tokens: HoldingToken[] = [];
  for (let start = 0; start < reserves.length; start += HOLDINGS_BATCH_RESERVES) {
    const chunk = reserves.slice(start, start + HOLDINGS_BATCH_RESERVES);
    tokens.push(...(await readChunk(client, call, chunk, owner, blockNumber, blockLabel)));
  }
  return { reserveCount: reserves.length, tokens };
}
