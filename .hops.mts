import { createPublicClient, webSocket, parseAbi, formatUnits } from 'viem';
import { base } from 'viem/chains';
const client = createPublicClient({ chain: base, transport: webSocket(process.env.BASE_RPC_URL!) });
const F = '0x33128a8fC17869897dcE68Ed026d694621f6FDfD';
const tBTC = '0x236aa50979D5f3De3Bd1Eeb40E81137F22ab794b';
const mates = {
  cbBTC: '0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf',
  wstETH: '0xc1CBa3fCea344f92D9239c08C0568f6F2F0ee452',
  cbETH: '0x2Ae3F1Ec7F1F5012CFEab0185bfc7aa3cf0DEc22',
  USDbC: '0xd9aAEc86B65D86f6A7B5B1b0c42FFA531710b6CA',
  weETH: '0x04C0599Ae5A44757c0af6F9eC3b93da8976c150A',
  EURC: '0x60a3E35Cc302bFA44Cb288Bc5a4F316Fdb1adb42',
  WETH: '0x4200000000000000000000000000000000000006',
  USDC: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
} as const;
const fac = parseAbi(['function getPool(address,address,uint24) view returns (address)']);
const v3 = parseAbi(['function liquidity() view returns (uint128)']);
const erc = parseAbi(['function balanceOf(address) view returns (uint256)','function decimals() view returns (uint8)']);
const oracle = parseAbi(['function getAssetPrice(address) view returns (uint256)']);
const bn = await client.getBlockNumber();
const dec = async (a: `0x${string}`) => Number(await client.readContract({ address: a, abi: erc, functionName: 'decimals', blockNumber: bn })).valueOf();
const px = async (a: `0x${string}`) => Number(formatUnits(await client.readContract({ address: '0x2Cc0Fc26eD4563A5ce5e8bdcfe1A2878676Ae156', abi: oracle, functionName: 'getAssetPrice', args: [a], blockNumber: bn }), 8));
const pd = { tBTC: await dec(tBTC), ...{} } as Record<string, number>;
for (const [k, a] of Object.entries(mates)) pd[k] = await dec(a as `0x${string}`);
console.log('block', bn.toString(), 'decimals', JSON.stringify(pd), 'tBTCusd', await px(tBTC));
for (const [name, mate] of Object.entries(mates)) {
  for (const fee of [100, 500, 3000, 10000]) {
    const pool = await client.readContract({ address: F, abi: fac, functionName: 'getPool', args: [tBTC, mate as `0x${string}`, fee], blockNumber: bn }) as `0x${string}`;
    if (pool === '0x0000000000000000000000000000000000000000') continue;
    const [liq, bT, bM] = await Promise.all([
      client.readContract({ address: pool, abi: v3, functionName: 'liquidity', blockNumber: bn }),
      client.readContract({ address: tBTC, abi: erc, functionName: 'balanceOf', args: [pool], blockNumber: bn }),
      client.readContract({ address: mate as `0x${string}`, abi: erc, functionName: 'balanceOf', args: [pool], blockNumber: bn }),
    ]);
    const outUsd = Number(formatUnits(bM as bigint, pd[name]!)) * (await px(mate as `0x${string}`));
    console.log(name.padEnd(7), String(fee).padStart(5), pool, 'liq', liq.toString(), 'tBTCin', Number(formatUnits(bT as bigint, 18)).toFixed(4), 'outUSD', Math.round(outUsd));
  }
}
process.exit(0);
