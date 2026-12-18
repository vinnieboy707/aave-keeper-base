# Rescue and cash-out rules

[← docs map](INDEX.md)

This page records the owner-only ERC-20 rescue script, the gaps that remain in
the deployed contract, the plan for a future contract version, and the Base
v1-v3 pause/zero-transfer runbook recorded for Chenzo. **Nothing on this page
was executed in this task. No contract was changed or deployed.**

## The current script: `npm run rescue:tokens`

`contracts/FlashLiquidator.sol` has `rescueToken(address token, address to, uint256 amount)`.
It is owner-only and refuses `to = address(0)`, but the deployed contract accepts
any recipient chosen by the owner. The repo script closes that gap off-chain:
the recipient is fixed to the cold owner
`0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a`.

Dry run — reads the chain, the owner role, every reserve balance and the gas,
signs nothing:

```bash
CHAIN_ID=1 RPC_URL=https://ethereum-rpc.publicnode.com npm run rescue:tokens -- --dry-run
```

Real rescue — same reads, then one `rescueToken(token, cold owner, balance)` per
non-zero reserve with pinned EIP-1559 fees:

```bash
CHAIN_ID=1 RPC_URL=https://ethereum-rpc.publicnode.com npm run rescue:tokens -- --confirm
```

The key comes only from `OWNER_KEY`, the owner keystore (`OWNER_KEYSTORE_FILE`
plus its password), or a hidden prompt. `PRIVATE_KEY`, `DEPLOY_KEY` and the
keeper keystore are never read. The script reads the Aave pool's
`getReservesList()`, then `symbol()`, `decimals()` and `balanceOf(contract)` for
each reserve, and sends only non-zero balances. After every receipt it reads the
contract balance back to zero and checks that the cold owner gained the rescued
amount.

| Refusal | What it prevents |
| --- | --- |
| Key is not `owner()` or disagrees with `OWNER_ADDRESS` | A third party, including the hot operator, cannot call the rescue |
| `--to` is any address other than the cold owner | Funds cannot be redirected to another wallet, contract or operator |
| RPC answers another chain | A rescue on the wrong chain cannot be signed |
| Contract or reserve has no code | A failed read is refused instead of sending to nothing |
| A reserve balance exceeds the owner's ETH for gas | The rescue refuses before the first signature |
| Receipt status is not `success` | A reverted rescue stops the run and is reported |
| Contract balance is not zero or owner did not gain the amount | A receipt alone is not accepted as proof of where tokens went |
| Zero balance | No transaction is built for a token the contract does not hold |

### What the current contract cannot do

- **Native ETH rescue is not available.** `contracts/FlashLiquidator.sol` has no
  function that sends its ETH balance to the owner. G2 stays open for the
  deployed Base v4 and Ethereum mainnet contracts. Do not send ETH to a
  FlashLiquidator expecting to recover it.
- **Base v4 is an older hash-only build.** Read on Base at block 71,913,681
  (2026-12-18T05:51:51Z): 7,678 bytes, `keccak256(code)`
  `0x58aae663e3433e03a6c1f783e821d8e8d7cf8478a40599af7e875e01bb1a5b62`, matching
  `data/executor-deployment.json`. The current source at commit `30aec62`
  (`contracts/FlashLiquidator.sol` last changed in `d50f872`, 2026-12-11T09:05:33Z)
  compiles with solc 0.8.26 optimizer 200 to 7,678 bytes with `keccak256`
  `0xe2d1c0c3b0a82ba416cd785765f376ee3278f117dd33786990c8899ffabbe37c`. The hash
  differs, so v4 is an older hash-only build and its source is not verified
  against this tree.
- **Base v2 source is unverified.** Read at the same Base block: 7,880 bytes,
  `keccak256(code)`
  `0x56b94b1c611c3eb14f8f99ac4878eac3275cbe3a90c3004f9c46560de3b0e336`. All 11
  commits of `contracts/FlashLiquidator.sol` reachable from `30aec62` (`d50f872`,
  `1567840`, `d2fd66a`, `b6d20ea`, `66d4776`, `490ef54`, `c5dce35`, `bcb908e`,
  `cca0ed2`, `5712962`, `b45ba7b`) were compiled with solc 0.8.26 optimizer 200
  and none hashes to that value. Basescan also returned source not verified on
  2026-12-10.

## Plan only: a future contract version with ETH sweep and locked rescue

This is a written plan for a future version. It is not implemented, not
deployed, and does not change either live contract. When a future contract
version is authorised, it should:

1. Add an owner-only native ETH sweep that has no recipient argument. It sends
   the contract's full ETH balance to the immutable `owner` and emits an event
   with the amount. There is no arbitrary `to` parameter to redirect.
2. Change ERC-20 rescue so the destination is also the immutable `owner` only:
   either `rescueToken(address token, uint256 amount)` with no recipient
   parameter, or keep the selector and revert unless `to == owner`. The repo
   script already locks to the cold owner; the future contract should enforce
   the same rule on chain.
3. Keep both functions owner-only and keep the owner immutable. A compromised
   operator key must still be unable to sweep ETH, move tokens or redirect them.
4. Add tests for: a non-owner cannot call either function; the ETH sweep cannot
   name a recipient; token rescue rejects any recipient other than the cold
   owner; swept ETH and rescued tokens reach the cold owner. Then run the full
   gate and record the new bytecode hash and source match before any deploy.
5. Add the new audit findings and deploy only after the owner authorises it.
   Until then, the live contracts keep their current surface and this plan
   stays a plan.

## Base v1-v3 old operator pause and zero-transfer runbook — recorded for Chenzo, not executed

Read on Base at block 71,913,681 (2026-12-18T05:51:51Z): Base v1, v2 and v3 are
all still unpaused, and all three still name the old operator
`0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0`. Their owner is the cold owner
`0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a`. These commands are owner-only:
the old operator key cannot pause or change the operator. Run them only from
the owner device with the owner keystore when Chenzo decides to retire these
old contracts. They were **not executed** by this task.

| Contract | Address | Pause command | Zero-transfer command |
| --- | --- | --- | --- |
| v1 | `0x1d8030e69E9f356e1c747D00C70371989D835f12` | `cast send 0x1d8030e69E9f356e1c747D00C70371989D835f12 "setPaused(bool)" true --rpc-url https://mainnet.base.org --keystore ~/owner-keystore.json --password-file ~/owner-password.txt` | `cast send 0x1d8030e69E9f356e1c747D00C70371989D835f12 "setOperator(address)" 0x0000000000000000000000000000000000000000 --rpc-url https://mainnet.base.org --keystore ~/owner-keystore.json --password-file ~/owner-password.txt` |
| v2 | `0x931aD295eB52c2FBA8d54119849B07A2BC01E083` | `cast send 0x931aD295eB52c2FBA8d54119849B07A2BC01E083 "setPaused(bool)" true --rpc-url https://mainnet.base.org --keystore ~/owner-keystore.json --password-file ~/owner-password.txt` | `cast send 0x931aD295eB52c2FBA8d54119849B07A2BC01E083 "setOperator(address)" 0x0000000000000000000000000000000000000000 --rpc-url https://mainnet.base.org --keystore ~/owner-keystore.json --password-file ~/owner-password.txt` |
| v3 | `0xe6d017c30898077a86fd299ed09e27a48070e2ee` | `cast send 0xe6d017c30898077a86fd299ed09e27a48070e2ee "setPaused(bool)" true --rpc-url https://mainnet.base.org --keystore ~/owner-keystore.json --password-file ~/owner-password.txt` | `cast send 0xe6d017c30898077a86fd299ed09e27a48070e2ee "setOperator(address)" 0x0000000000000000000000000000000000000000 --rpc-url https://mainnet.base.org --keystore ~/owner-keystore.json --password-file ~/owner-password.txt` |

Pause first, then zero the operator, for each contract. The old operator key
must not be used for these calls; it is not the owner. Record each transaction
and the reason in the run log after Chenzo executes them.
