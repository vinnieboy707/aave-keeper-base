/**
 * Sweeps accumulated profit from the keeper EOA to your own address.
 *
 *   npm run sweep                              show what would move (sends nothing)
 *   npm run sweep -- --to 0xYourAddress        same, explicit destination
 *   npm run sweep -- --to 0xYourAddress --confirm   send it
 *
 * Profit is paid in the debt asset of each liquidation, so this walks every
 * Aave reserve the pool lists and moves any non-zero balance. ETH is swept down
 * to a gas reserve (default 0.005 ETH) so the keeper can still bid and pay for
 * its own sends. `--keep 0.01` overrides it.
 *
 * No key is ever printed; the signer comes from PRIVATE_KEY.
 */
import {
  createPublicClient,
  createWalletClient,
  formatEther,
  formatUnits,
  getAddress,
  http,
  isAddress,
  parseAbi,
  parseEther,
  type Address,
  type Hex,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { base } from 'viem/chains';
import { loadConfig } from '../src/config.js';
import { attachKeeperSigner } from '../src/signer.js';
import { planSweep, type TokenBalance } from '../src/sweep.js';

const POOL = parseAbi(['function getReservesList() view returns (address[])']);
const ERC20 = parseAbi([
  'function symbol() view returns (string)',
  'function decimals() view returns (uint8)',
  'function balanceOf(address) view returns (uint256)',
  'function transfer(address to, uint256 amount) returns (bool)',
]);

const CONFIRM = process.argv.includes('--confirm');

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index === -1 ? undefined : process.argv[index + 1];
}

async function main(): Promise<void> {
  const cfg = loadConfig();
  attachKeeperSigner(cfg);
  const client = createPublicClient({ chain: base, transport: http(cfg.rpcUrls[0], { retryCount: 2, timeout: 30_000 }) });

  const chainId = await client.getChainId();
  if (chainId !== 8453) throw new Error(`refusing to sweep: RPC is chain ${chainId}, expected 8453`);

  if (cfg.privateKey === undefined) throw new Error('PRIVATE_KEY is not set, so there is no keeper wallet to sweep from');
  const account = privateKeyToAccount(cfg.privateKey);
  const owner = getAddress(account.address);

  const destinationRaw = arg('to') ?? process.env.SWEEP_TO;
  if (destinationRaw === undefined || destinationRaw.trim() === '') {
    throw new Error('no destination: pass --to 0x... or set SWEEP_TO. Nothing is sent without an explicit address');
  }
  if (!isAddress(destinationRaw, { strict: false })) throw new Error(`destination is not an address: ${destinationRaw}`);
  const destination = getAddress(destinationRaw.toLowerCase());
  if (destination === owner) throw new Error('destination is the keeper itself, so a sweep would only cost gas');

  const keepWei = parseEther(arg('keep') ?? process.env.SWEEP_KEEP_ETH ?? '0.005');

  const reserves = (await client.readContract({
    address: cfg.poolAddress,
    abi: POOL,
    functionName: 'getReservesList',
  })) as readonly Address[];

  const tokens: TokenBalance[] = [];
  for (const address of reserves) {
    const amount = (await client.readContract({
      address,
      abi: ERC20,
      functionName: 'balanceOf',
      args: [owner],
    })) as bigint;
    if (amount === 0n) continue;

    let symbol = address.slice(0, 8);
    try {
      symbol = (await client.readContract({ address, abi: ERC20, functionName: 'symbol' })) as string;
    // strict: sweep by address rather than skip the balance
    } catch {
      /* a reserve without a symbol string still gets swept, labelled by address */
    }
    let decimals = 18;
    try {
      decimals = Number(await client.readContract({ address, abi: ERC20, functionName: 'decimals' }));
    // strict: default to 18 decimals rather than skip the balance
    } catch {
      /* default to 18 rather than skip the balance */
    }
    tokens.push({ address, symbol, decimals, amount });
  }

  const ethBalanceWei = await client.getBalance({ address: owner });
  const plan = planSweep({ tokens, ethBalanceWei, keepWei });

  console.log(`keeper     ${owner}`);
  console.log(`destination ${destination}`);
  console.log(`ETH        ${formatEther(ethBalanceWei)} (keeping ${formatEther(keepWei)} for gas)`);
  for (const token of plan.tokens) {
    console.log(`  ${token.symbol.padEnd(10)} ${formatUnits(token.amount, token.decimals)}`);
  }
  console.log(`ETH to send ${formatEther(plan.ethWei)}`);
  for (const note of plan.notes) console.log(`note: ${note}`);
  if (plan.tokens.length === 0 && plan.ethWei === 0n) return;

  if (!CONFIRM) {
    console.log('\ndry run: nothing signed. Re-run with --confirm to send.');
    return;
  }

  const wallet = createWalletClient({ account, chain: base, transport: http(cfg.rpcUrls[0], { retryCount: 2, timeout: 30_000 }) });
  const hashes: { label: string; hash: Hex }[] = [];

  for (const token of plan.tokens) {
    const hash = await wallet.writeContract({
      address: token.address,
      abi: ERC20,
      functionName: 'transfer',
      args: [destination, token.amount],
    });
    console.log(`sent ${token.symbol}: ${hash}`);
    await client.waitForTransactionReceipt({ hash, confirmations: 1 });
    hashes.push({ label: token.symbol, hash });
  }

  if (plan.ethWei > 0n) {
    const hash = await wallet.sendTransaction({ to: destination, value: plan.ethWei });
    console.log(`sent ETH: ${hash}`);
    await client.waitForTransactionReceipt({ hash, confirmations: 1 });
    hashes.push({ label: 'ETH', hash });
  }

  const leftEth = await client.getBalance({ address: owner });
  console.log(`\ndone: ${hashes.length} transfer(s). Keeper ETH left: ${formatEther(leftEth)}`);
  console.log('every transfer above is confirmed; check the destination balance to see it arrive');
}

main().catch((err: unknown) => {
  console.error('sweep failed:', err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
