const hosts = ['https://eth.drpc.org', 'https://rpc.flashbots.net', 'https://mainnet.gateway.tenderly.co'];
const pool = '0xce1790BB9f2327525d5e99B2C2b92EB5a486c6f8';
const calls = [
  ['liquidity', '0x1a686502'],
  ['fee', '0xddca3f43'],
  ['slot0', '0x3850c7bd'],
  ['cbBTC balanceOf(pool)', '0x70a08231000000000000000000000000' + pool.slice(2)],
];
const cbBtc = '0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf';
const weth = '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2';
const bal = (token) => '0x70a08231000000000000000000000000' + pool.slice(2).toLowerCase() + '000000000000000000000000' + token.slice(2).toLowerCase();
async function rpc(host, method, params) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(host, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
    if (!res.ok) { await new Promise(r => setTimeout(r, 800 * (attempt + 1))); continue; }
    const j = await res.json();
    if (j.error) throw new Error(`${host} ${method}: ${JSON.stringify(j.error)}`);
    return j.result;
  }
  throw new Error(`${host} ${method}: HTTP failed`);
}
let out;
for (const host of hosts) {
  try {
    const bn = await rpc(host, 'eth_blockNumber', []);
    const block = await rpc(host, 'eth_getBlockByNumber', [bn, false]);
    const liq = await rpc(host, 'eth_call', [{ to: pool, data: '0x1a686502' }, bn]);
    const fee = await rpc(host, 'eth_call', [{ to: pool, data: '0xddca3f43' }, bn]);
    const slot0 = await rpc(host, 'eth_call', [{ to: pool, data: '0x3850c7bd' }, bn]);
    const cb = await rpc(host, 'eth_call', [{ to: cbBtc, data: bal(cbBtc) }, bn]);
    const wb = await rpc(host, 'eth_call', [{ to: weth, data: bal(weth) }, bn]);
    const code = await rpc(host, 'eth_getCode', [pool, bn]);
    out = { host, block: parseInt(bn, 16), block_hash: block.hash, block_time_utc: new Date(parseInt(block.timestamp, 16) * 1000).toISOString(), read_utc: new Date().toISOString(), liquidity: BigInt(liq).toString(), fee: parseInt(fee, 16), slot0_sqrtPriceX96: BigInt('0x' + slot0.slice(2, 66)).toString(), slot0_tick: Number(BigInt.asIntN(256, BigInt('0x' + slot0.slice(66, 130)))), cbBTC_balance: BigInt(cb).toString(), WETH_balance: BigInt(wb).toString(), codeBytes: (code.length - 2) / 2 };
    break;
  } catch (e) { out = { error: String(e), host }; }
}
console.log(JSON.stringify(out, null, 2));
