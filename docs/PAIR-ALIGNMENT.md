# Pair alignment per chain

Read on 2026-12-21. The inventory JSON is
`data/codebase-inventory-2026-12-21.json` with 61 pair rows after this pass.

## Arbitrum One (42161)

- Reserves were read from the live Aave V3 Pool
  `0x794a61358D6845594F94dc1DB02A252b5b4814aD` with `getReservesList()`
  through `https://arb1.arbitrum.io/rpc`. The read returned 21 reserves.
- Symbols were read from each reserve with `symbol()`.
- Pools were read from the live Uniswap V3 factory
  `0x1F98431c8aD98523631AE4a59f267346ea31F984` with
  `getPool(asset, WETH or USDC, fee)` for fee tiers 500 and 3000. Every pool was
  checked with `getCode` and only non-empty pools were kept.
- The result is 27 pair rows, `pair-036` to `pair-062` in the inventory JSON,
  across WETH/USDC and each reserve against WETH and USDC.
- Flash lenders with code on this chain are the Aave V3 Pool above and the
  Balancer V2 Vault `0xBA12222222228d8Ba445958a75a0704d566BF2C8` (recorded in
  `src/chains.ts`). Every path is therefore reachable with a flash lender on the
  same chain once the owner allows it.
- Status is `READY FOR ALLOWLIST`. The universal contract is not deployed and no
  owner allowlist exists yet. No address was invented.

## Base (8453)

- The USDbC pair `USDbC -> WETH, 0.05%` is marked `DROPPED`: it is a dead path
  and must not be routed.
- The weETH/WETH 0.05% pair is `PENDING`: the owner `setPathAllowed` call is
  missing, so the pair is not reachable yet. The existing allowed paths stay
  reachable through the Balancer V2 Vault on Base.

## Ethereum mainnet (1)

- The USDbC row stays dropped: USDbC is not a chain 1 reserve.
- The weETH/WETH 0.05% pair is `PENDING`: the owner `setPathAllowed` call is
  missing. Allowed paths use the Balancer V2 Vault on mainnet.

## Rule applied

Every allowed path names a swap pool and a flash lender on the same chain. A
pending or dropped path is not counted as reachable. The owner calls that clear
the pending rows are in the needs-Chenzo list.
