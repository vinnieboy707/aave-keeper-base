// PURPOSE: The executor, dry-run only.
/**
 * The executor, dry-run only.
 *
 * It builds one transaction, proves it against the chain, and stops. It cannot
 * sign and it cannot broadcast: there is no key, no wallet client and no raw
 * transaction send method in this module. A later, separate piece may sign a
 * plan this module wrote; that piece is not here, and nothing in this file can
 * reach it.
 *
 * The order is the contract. Each step refuses with one named code and the
 * measurement that produced it, and the first refusal ends the plan:
 *
 *   1. `bad_checksum`            every input address must already be EIP-55
 *   2. `wrong_chain`             `eth_chainId` must answer the record's chain
 *   3. `contract_mismatch`       code must exist and hash to the record
 *   4. `amount_bad`              a decimal string, in the token's own decimals
 *      `over_cap`                and its USD value must be inside the cap
 *   5. `destination_not_allowed` the recipient must be on the allowlist
 *   6. `insufficient_gas`        balance must cover the worst case with headroom
 *   7. `simulation_reverted`     `eth_call` from the sender must succeed
 *
 * A plan is returned only when all seven pass. The plan carries a sha256 of
 * itself, so the file and the printed hash prove the same bytes.
 */
import { createHash } from 'node:crypto';
import { encodeFunctionData, keccak256, toHex } from 'viem';

/** USD amounts are integers with 8 decimals, like the Aave oracle's price. */
export const USD_SCALE = 100_000_000n;

export type RefusalCode =
  | 'bad_checksum'
  | 'wrong_chain'
  | 'contract_mismatch'
  | 'amount_bad'
  | 'over_cap'
  | 'destination_not_allowed'
  | 'insufficient_gas'
  | 'simulation_reverted';

export interface Refusal {
  ok: false;
  code: RefusalCode;
  message: string;
  detail: Record<string, unknown>;
}

/** The pinned deployment: the code hash and the one allowlisted recipient. */
export interface DeploymentRecord {
  chainId: number;
  contract: string;
  codeHash: string;
  codeBytes: number;
  allowedDestinations: string[];
  recordedAt: string;
  note: string;
}

/** Read-only chain access. Nothing here can sign or broadcast. */
export interface ExecutorRpc {
  chainId(): Promise<bigint>;
  code(address: string): Promise<string>;
  balance(address: string): Promise<bigint>;
  gasPrice(): Promise<bigint>;
  call(transaction: {
    from: string;
    to: string;
    value: string;
    data: string;
    gas: string;
  }): Promise<{ ok: true; data: string } | { ok: false; error: string }>;
  /** Host only, never the URL: a paid endpoint hides its key in the path. */
  answeredBy(): string;
  /** Every host that answered, in order of first use. */
  hosts(): readonly string[];
}

export interface ExecutionRequest {
  deployment: DeploymentRecord;
  token: { address: string; symbol: string; decimals: number };
  /** A decimal string. It is never parsed through a float. */
  amount: string;
  /** USD price of one whole token, 8 decimals. */
  usdPerToken8: bigint;
  /** The per-trade cap, in USD with 8 decimals. */
  maxTradeUsd: bigint;
  /** USD price of one ETH, 8 decimals. */
  ethUsd8: bigint;
  recipient: string;
  gasLimit: bigint;
  /** 2 means the worst case is doubled. It must be at least 2. */
  gasHeadroom: bigint;
}

export interface ExecutionPlan {
  version: 1;
  hashScope: string;
  builtAt: string;
  chainId: number;
  sender: string;
  recipient: string;
  contract: { address: string; codeHash: string; codeBytes: number };
  token: { address: string; symbol: string; decimals: number };
  amount: { text: string; units: string; usd: string };
  gas: { priceWei: string; limit: string; headroom: string; worstCaseWei: string; worstCaseUsd: string };
  balance: { wei: string; usd: string };
  simulation: { ok: boolean; data: string };
  transaction: { from: string; to: string; value: string; data: string; gas: string };
  rpc: { answeredBy: string; hosts: string[] };
  sha256: string;
}

export type PlanResult = { ok: true; plan: ExecutionPlan } | Refusal;

const ERC20_TRANSFER = [
  {
    type: 'function',
    name: 'transfer',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'to', type: 'address' },
      { name: 'amount', type: 'uint256' },
    ],
    outputs: [{ name: '', type: 'bool' }],
  },
] as const;

function refuse(code: RefusalCode, message: string, detail: Record<string, unknown> = {}): Refusal {
  return { ok: false, code, message, detail };
}

/**
 * EIP-55, computed here rather than normalised by a library. The checksum is
 * the uppercase/lowercase pattern of the hex body, keyed by the keccak256 of the
 * lowercase body.
 */
export function toChecksumAddress(address: string): string {
  const body = address.toLowerCase().replace(/^0x/, '');
  if (!/^[0-9a-f]{40}$/.test(body)) return address;
  const hash = keccak256(toHex(body)).slice(2);
  let out = '0x';
  for (let index = 0; index < body.length; index += 1) {
    const digit = Number.parseInt(hash[index] ?? '0', 16);
    const char = body[index] ?? '';
    out += digit >= 8 ? char.toUpperCase() : char;
  }
  return out;
}

/**
 * Refuses any address that is not already in its EIP-55 form. A lowercase body
 * is a refusal, not a value to normalise: silently fixing case is how a typo in
 * one character of another address becomes a correct-looking recipient.
 */
export function checkAddress(
  input: string,
  role: string,
): { ok: true; address: `0x${string}` } | Refusal {
  if (!/^0x[0-9a-fA-F]{40}$/.test(input)) {
    return refuse('bad_checksum', `${role} ${input} is not a 20-byte hex address`, { role, address: input });
  }
  const expected = toChecksumAddress(input);
  if (input !== expected) {
    return refuse('bad_checksum', `${role} ${input} is not EIP-55; the expected form is ${expected}`, {
      role,
      address: input,
      expected,
    });
  }
  return { ok: true, address: input as `0x${string}` };
}

/** A decimal string into base units, with no float anywhere in the path. */
function parseAmount(
  input: string,
  decimals: number,
): { ok: true; units: bigint } | Refusal {
  const text = input.trim();
  if (!/^\d+(?:\.\d+)?$/.test(text)) {
    return refuse('amount_bad', `amount "${input}" is not a decimal string`, { amount: input });
  }
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 36) {
    return refuse('amount_bad', `the token decimals ${String(decimals)} are not a usable count`, { decimals });
  }
  const parts = text.split('.');
  const whole = parts[0] ?? '0';
  const fraction = parts[1] ?? '';
  if (fraction.length > decimals) {
    return refuse(
      'amount_bad',
      `amount "${input}" has ${fraction.length} decimals; the token allows ${decimals}`,
      { amount: input, decimals, given: fraction.length },
    );
  }
  const padded = (fraction + '0'.repeat(decimals)).slice(0, decimals);
  const units = BigInt(whole) * 10n ** BigInt(decimals) + (padded === '' ? 0n : BigInt(padded));
  if (units === 0n) {
    return refuse('amount_bad', `amount "${input}" is zero`, { amount: input });
  }
  return { ok: true, units };
}

/** USD with 8 decimals as a decimal string, for printing and for the plan. */
export function formatUsd8(value: bigint): string {
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const whole = abs / USD_SCALE;
  const fraction = (abs % USD_SCALE).toString().padStart(8, '0').replace(/0+$/, '');
  return `${negative ? '-' : ''}${whole.toString()}${fraction === '' ? '' : `.${fraction}`}`;
}

function weiToUsd8(wei: bigint, ethUsd8: bigint): bigint {
  return (wei * ethUsd8) / 10n ** 18n;
}

/**
 * Builds and proves one transaction. Returns the plan or the first refusal.
 * It never throws for a refusal; a transport failure is the caller's to report.
 */
export async function planExecution(
  request: ExecutionRequest,
  rpc: ExecutorRpc,
): Promise<PlanResult> {
  // 1. Checksum first: before the chain, before the amount, before anything.
  const contract = checkAddress(request.deployment.contract, 'contract');
  if (!contract.ok) return contract;
  const token = checkAddress(request.token.address, 'token');
  if (!token.ok) return token;
  const recipient = checkAddress(request.recipient, 'recipient');
  if (!recipient.ok) return recipient;

  // 2. The chain. Never plan on the wrong one.
  const chainId = await rpc.chainId();
  if (chainId !== BigInt(request.deployment.chainId)) {
    return refuse(
      'wrong_chain',
      `the RPC answered chain ${chainId}; this plan is for chain ${request.deployment.chainId}`,
      { got: Number(chainId), expected: request.deployment.chainId },
    );
  }

  // 3. The contract: code must exist and hash to the record.
  const code = await rpc.code(contract.address);
  const codeBytes = Math.max(0, (code.length - 2) / 2);
  const gotHash = code === '0x' ? '0x' : keccak256(code as `0x${string}`);
  if (code === '0x' || gotHash !== request.deployment.codeHash) {
    return refuse(
      'contract_mismatch',
      code === '0x'
        ? `no code at ${contract.address}; the deployment record says ${request.deployment.codeBytes} bytes with hash ${request.deployment.codeHash}`
        : `the code at ${contract.address} hashes to ${gotHash}; the deployment record says ${request.deployment.codeHash}`,
      { address: contract.address, expected: request.deployment.codeHash, got: gotHash, codeBytes },
    );
  }

  // 4. The amount, in the token's own decimals, then the USD cap.
  const parsed = parseAmount(request.amount, request.token.decimals);
  if (!parsed.ok) return parsed;
  if (typeof request.maxTradeUsd !== 'bigint' || request.maxTradeUsd <= 0n) {
    return refuse(
      'over_cap',
      `the per-trade cap is missing or not positive (${String(request.maxTradeUsd)} USD); refusing to plan without a cap`,
      { capUsd: String(request.maxTradeUsd) },
    );
  }
  const amountUsd8 = (parsed.units * request.usdPerToken8) / 10n ** BigInt(request.token.decimals);
  if (amountUsd8 > request.maxTradeUsd) {
    return refuse(
      'over_cap',
      `amount is ${formatUsd8(amountUsd8)} USD; the per-trade cap is ${formatUsd8(request.maxTradeUsd)} USD`,
      {
        amountUsd: formatUsd8(amountUsd8),
        capUsd: formatUsd8(request.maxTradeUsd),
        units: parsed.units.toString(),
      },
    );
  }

  // 5. The destination, checked against the record's allowlist as written.
  for (const entry of request.deployment.allowedDestinations) {
    const checked = checkAddress(entry, 'allowlist entry');
    if (!checked.ok) return checked;
  }
  const allowed = request.deployment.allowedDestinations.map((entry) => toChecksumAddress(entry));
  if (!allowed.includes(recipient.address)) {
    return refuse(
      'destination_not_allowed',
      `recipient ${recipient.address} is not the operator on the allowlist (${allowed.join(', ')})`,
      { recipient: recipient.address, allowed },
    );
  }

  // 6. Balance and gas, at the worst case, with the headroom doubled.
  if (request.gasHeadroom < 2n) {
    return refuse('insufficient_gas', `the gas headroom ${request.gasHeadroom} is below 2x`, {
      headroom: request.gasHeadroom.toString(),
    });
  }
  const balance = await rpc.balance(recipient.address);
  const gasPrice = await rpc.gasPrice();
  if (typeof gasPrice !== 'bigint' || gasPrice <= 0n) {
    return refuse(
      'insufficient_gas',
      `eth_gasPrice returned ${String(gasPrice)} wei; a zero gas price makes the balance check pass, so the cost is unproven`,
      { gasPriceWei: String(gasPrice) },
    );
  }
  const worstWei = request.gasLimit * gasPrice * request.gasHeadroom;
  if (balance < worstWei) {
    const shortfallWei = worstWei - balance;
    return refuse(
      'insufficient_gas',
      `balance ${balance} wei (${formatUsd8(weiToUsd8(balance, request.ethUsd8))} USD) cannot cover ` +
        `the worst case ${worstWei} wei (${formatUsd8(weiToUsd8(worstWei, request.ethUsd8))} USD); ` +
        `shortfall ${shortfallWei} wei (${formatUsd8(weiToUsd8(shortfallWei, request.ethUsd8))} USD)`,
      {
        balanceWei: balance.toString(),
        balanceUsd: formatUsd8(weiToUsd8(balance, request.ethUsd8)),
        costWei: worstWei.toString(),
        costUsd: formatUsd8(weiToUsd8(worstWei, request.ethUsd8)),
        shortfallWei: shortfallWei.toString(),
        shortfallUsd: formatUsd8(weiToUsd8(shortfallWei, request.ethUsd8)),
        gasPriceWei: gasPrice.toString(),
        gasLimit: request.gasLimit.toString(),
        gasHeadroom: request.gasHeadroom.toString(),
      },
    );
  }

  // 7. The simulation: the exact transaction, from the sender's address.
  const data = encodeFunctionData({
    abi: ERC20_TRANSFER,
    functionName: 'transfer',
    args: [recipient.address, parsed.units],
  });
  const transaction = {
    from: recipient.address,
    to: token.address,
    value: '0x0',
    data,
    gas: `0x${request.gasLimit.toString(16)}`,
  };
  const simulated = await rpc.call(transaction);
  if (!simulated.ok) {
    return refuse('simulation_reverted', simulated.error, {
      from: transaction.from,
      to: transaction.to,
      data: transaction.data,
    });
  }

  // 8. The plan, with its own hash over the body that excludes the hash itself.
  const body = {
    version: 1 as const,
    hashScope: 'sha256 over this object without the sha256 field, JSON, in this key order',
    builtAt: new Date().toISOString(),
    chainId: request.deployment.chainId,
    sender: recipient.address,
    recipient: recipient.address,
    contract: {
      address: contract.address,
      codeHash: request.deployment.codeHash,
      codeBytes: request.deployment.codeBytes,
    },
    token: { address: token.address, symbol: request.token.symbol, decimals: request.token.decimals },
    amount: { text: request.amount.trim(), units: parsed.units.toString(), usd: formatUsd8(amountUsd8) },
    gas: {
      priceWei: gasPrice.toString(),
      limit: request.gasLimit.toString(),
      headroom: request.gasHeadroom.toString(),
      worstCaseWei: worstWei.toString(),
      worstCaseUsd: formatUsd8(weiToUsd8(worstWei, request.ethUsd8)),
    },
    balance: { wei: balance.toString(), usd: formatUsd8(weiToUsd8(balance, request.ethUsd8)) },
    simulation: { ok: true, data: simulated.data },
    transaction,
    rpc: { answeredBy: rpc.answeredBy(), hosts: [...rpc.hosts()] },
  };
  const sha256 = createHash('sha256').update(JSON.stringify(body)).digest('hex');
  return { ok: true, plan: { ...body, sha256 } };
}
