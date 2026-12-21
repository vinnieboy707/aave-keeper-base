# Aave V3 Ethereum Mainnet Full-History Discovery Scan (2026-12-20)

[← docs map](../INDEX.md) | [Previous 10,000-block Ethereum scan →](discovery-aave-mainnet-2026-12-20.md)

Read-only full-history discovery scan of Aave V3 borrowers on Ethereum mainnet (chain ID `1`). No transaction was signed or sent, no money moved, no key was printed, and no write was made to the live watchlist `data/liquidation-scout/watchlist.json` or Supabase. Health factor, debt, group totals and bonus math used `BigInt` only. All read times are in `America/Los_Angeles` (`PST`, UTC-8).

## 1. Sources, Block and Coverage

| Item | Value | Source | Read time (America/Los_Angeles) |
| --- | --- | --- | --- |
| Chain | Ethereum mainnet (chain ID `1`) | `https://ethereum-rpc.publicnode.com` `eth_chainId` | 2026-12-20 16:07:17 PST |
| Aave V3 Pool | `0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2` | `src/chains.ts` and Aave V3 Ethereum deployment; deployment block from Etherscan V2 `contract/getcontractcreation` | 2026-12-20 16:07:17 PST |
| Deployment block | `16291127` | Etherscan V2 `contract/getcontractcreation` for the Pool | 2026-12-20 14:27 PST |
| Pinned head block | `26674736` (block time `2026-12-20T22:59:47.000Z`, 2026-12-20 14:59:47 PST) | `https://ethereum-rpc.publicnode.com` `eth_blockNumber` and `eth_getBlockByNumber` | 2026-12-20 15:09:10 PST |
| Head block hash | `0x4fdb80d9a2420c54ed6724a98320aa1fb5533672645fbc588adb66f94ca45214` | `https://ethereum-rpc.publicnode.com` `eth_getBlockByNumber` | 2026-12-20 15:09:10 PST |
| Borrower set source (used) | Etherscan V2 `logs/getLogs` (`chainid=1`), `topic0=0xb3d084820fb1a9decffb176436bd02558d15fac9b0ddfed8c465bc7359d7dce0`, `fromBlock=16291127`, `toBlock=26674736`, `offset=1000`, pages 1-10 per range, split when page 10 was full | Etherscan V2 API `https://api.etherscan.io/v2/api` | 2026-12-20 14:59:50 PST to 2026-12-20 15:07:51 PST |
| Etherscan V2 requests / retries / splits / leaf ranges / malformed logs / errors | `1906` / `696` / `16` / `224` / `0` / `0` | Etherscan V2 `logs/getLogs` | 2026-12-20 15:07:51 PST |
| Block coverage | `10383610` of `10383610` blocks covered = **100.0000%**, gaps `0` | Disjoint Etherscan V2 ranges from deployment block through pinned head | 2026-12-20 15:07:51 PST |
| Account state source | https://eth.drpc.org, https://mainnet.gateway.tenderly.co Aave V3 Pool `getUserAccountData(address)` via Multicall3, batch size `400`, pinned to block `26674736` | `https://eth.drpc.org, https://mainnet.gateway.tenderly.co` | 2026-12-20 15:09:10 PST to 2026-12-20 16:07:17 PST |
| Existing watchlist | `97` accounts at block `26645822`, rule `minDebtUsd=100000`, `maxHealthFactor=1.1` | `data/liquidation-scout/watchlist.json` | 2026-12-20 15:09:10 PST |

Preferred borrower-set sources were tried before the Etherscan fallback:

| Preferred source | Result | Read time (America/Los_Angeles) |
| --- | --- | --- |
| Aave V3 hosted subgraph (legacy) | fetch failed (getaddrinfo ENOTFOUND error.thegraph.com) | 2026-12-20 14:59:50 PST to 2026-12-20 14:59:50 PST |
| Aave V3 decentralized subgraph | {"errors":[{"message":"auth error: missing authorization header"}]} | 2026-12-20 14:59:50 PST to 2026-12-20 14:59:50 PST |
| Aave API v3 GraphQL | HTTP 200; schema has userBorrows, userMarketState, userSupplies, userTransactionHistory; userBorrows(request) requires UserBorrowsRequest.user (EvmAddress, NON_NULL=true) and there is no all-users-with-debt query | 2026-12-20 14:59:50 PST to 2026-12-20 14:59:50 PST |

No Aave subgraph or Aave API query could return the all-borrowers-with-debt set: the hosted subgraph DNS failed, the decentralized gateway required an authorization header, and the Aave API v3 schema requires a `user` address for `userBorrows`. The Etherscan V2 fallback succeeded for every block range, so the public-RPC `eth_getLogs` 2,000-block fallback was not needed.

## 2. Scan Totals

| Metric | Value | Source | Read time (America/Los_Angeles) |
| --- | --- | --- | --- |
| Borrow events read | `943,290` | Etherscan V2 `logs/getLogs` (`chainid=1`) | 2026-12-20 15:07:51 PST |
| Unique borrower addresses from Borrow logs | `91,154` | Etherscan V2 `logs/getLogs` (`chainid=1`) (`onBehalfOf` topic 2) | 2026-12-20 15:07:51 PST |
| Addresses read through RPC | `91,154` succeeded `91,154`, failed `0` | https://eth.drpc.org, https://mainnet.gateway.tenderly.co Aave V3 Pool `getUserAccountData(address)` via Multicall3 at block `26674736` | 2026-12-20 15:09:10 PST to 2026-12-20 16:07:17 PST |
| Borrowers who still owe (debt > 0) | `28,411` | https://eth.drpc.org, https://mainnet.gateway.tenderly.co Aave V3 Pool `getUserAccountData(address)` via Multicall3 at block `26674736`, `BigInt` | 2026-12-20 15:09:10 PST to 2026-12-20 16:07:17 PST |
| Borrowers with debt >= 10,000 USD | `9,291` | https://eth.drpc.org, https://mainnet.gateway.tenderly.co Aave V3 Pool `getUserAccountData(address)` via Multicall3 at block `26674736`, `BigInt` | 2026-12-20 15:09:10 PST to 2026-12-20 16:07:17 PST |
| Borrower-set coverage | **100% of Borrow history**: all `10383610` blocks from deployment block `16291127` to head `26674736` covered, `0` gaps; `100.0000%` block coverage | Etherscan V2 `logs/getLogs` (`chainid=1`) | 2026-12-20 15:07:51 PST |

Failed RPC reads are listed in section 5. A failed read is never counted as zero debt.

## 3. Health-Factor Groups with Debt >= 10,000 USD

The groups are cumulative: an account at or below 1.02 is also counted at or below 1.05 and 1.10. Every row requires `totalDebtBase >= 1000000000000` raw (`10,000.00000000` USD at 8 decimals).

| Group | Count | Total debt USD (exact, 1e8) | On 97-account watchlist | NOT on watchlist | Not-on-list debt USD | Group nominal bonus USD | Source | Read time (America/Los_Angeles) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| HF <= 1.02 | 78 | 256,748,579.26289407 | 20 | **58** | 144,432,288.04874558 | 12,837,428.9631447035 | https://eth.drpc.org, https://mainnet.gateway.tenderly.co Aave V3 Pool `getUserAccountData(address)` via Multicall3 at block `26674736` | 2026-12-20 15:09:10 PST to 2026-12-20 16:07:17 PST |
| HF <= 1.05 | 332 | 2,742,949,758.84852657 | 51 | **281** | 1,404,640,844.42818317 | 137,147,487.9424263285 | https://eth.drpc.org, https://mainnet.gateway.tenderly.co Aave V3 Pool `getUserAccountData(address)` via Multicall3 at block `26674736` | 2026-12-20 15:09:10 PST to 2026-12-20 16:07:17 PST |
| HF <= 1.10 | 476 | 3,305,686,620.74434972 | 72 | **404** | 1,600,661,066.12379071 | 165,284,331.0372174860 | https://eth.drpc.org, https://mainnet.gateway.tenderly.co Aave V3 Pool `getUserAccountData(address)` via Multicall3 at block `26674736` | 2026-12-20 15:09:10 PST to 2026-12-20 16:07:17 PST |

Not-on-list counts compare the lowercase address against all `97` entries in `data/liquidation-scout/watchlist.json` at its recorded block `26645822`. The group nominal bonus is `sum(totalDebtBase * 5)` at `1e10` scale for the whole group; not-on-list count and not-on-list debt are shown beside it.

## 4. Top 25 by Debt x 0.05

Top 25 accounts in the widest qualifying group (`HF <= 1.10` and `debt >= 10,000 USD`), sorted by `totalDebtBase * 5` at `1e10` scale descending. Bonus USD is the requested nominal `debt * 0.05`, not net profit.

| Rank | Address | On watchlist | Health factor (full precision, 1e18) | Debt USD (exact, 1e8) | Bonus USD (debt x 0.05, exact 1e10) | Source | Read time (America/Los_Angeles) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `0xf0bb20865277aBd641a307eCe5Ee04E79073416C` | Yes | `1.038501245832287225` | `656,650,737.67606354` | `32,832,536.8838031770` | https://eth.drpc.org, https://mainnet.gateway.tenderly.co Aave V3 Pool `getUserAccountData(address)` via Multicall3 at block `26674736` | 2026-12-20 15:09:10 PST to 2026-12-20 16:07:17 PST |
| 2 | `0x9600A48ed0f931d0c422D574e3275a90D8b22745` | Yes | `1.025388782098655750` | `501,456,778.60518444` | `25,072,838.9302592220` | https://eth.drpc.org, https://mainnet.gateway.tenderly.co Aave V3 Pool `getUserAccountData(address)` via Multicall3 at block `26674736` | 2026-12-20 15:09:10 PST to 2026-12-20 16:07:17 PST |
| 3 | `0xa711A3a64f2B2d7E05dc3F564d3862d7499c6d69` | No | `1.024448399970480975` | `384,367,492.92206020` | `19,218,374.6461030100` | https://eth.drpc.org, https://mainnet.gateway.tenderly.co Aave V3 Pool `getUserAccountData(address)` via Multicall3 at block `26674736` | 2026-12-20 15:09:10 PST to 2026-12-20 16:07:17 PST |
| 4 | `0x893aa69FBAA1ee81B536f0FbE3A3453e86290080` | Yes | `1.072255593843136578` | `266,863,123.55208060` | `13,343,156.1776040300` | https://eth.drpc.org, https://mainnet.gateway.tenderly.co Aave V3 Pool `getUserAccountData(address)` via Multicall3 at block `26674736` | 2026-12-20 15:09:10 PST to 2026-12-20 16:07:17 PST |
| 5 | `0xf34d97c680803358a468e3c56337deFAF85ca6DA` | No | `1.031095530286829385` | `207,744,112.44795649` | `10,387,205.6223978245` | https://eth.drpc.org, https://mainnet.gateway.tenderly.co Aave V3 Pool `getUserAccountData(address)` via Multicall3 at block `26674736` | 2026-12-20 15:09:10 PST to 2026-12-20 16:07:17 PST |
| 6 | `0xCDfA7EfE670869c6b6be4375654E0b206eF49c89` | No | `1.040592078956332908` | `170,125,821.42274512` | `8,506,291.0711372560` | https://eth.drpc.org, https://mainnet.gateway.tenderly.co Aave V3 Pool `getUserAccountData(address)` via Multicall3 at block `26674736` | 2026-12-20 15:09:10 PST to 2026-12-20 16:07:17 PST |
| 7 | `0x4F87De7d21aeF48090958f7342E1F69Dff790545` | No | `1.024802936885588976` | `106,056,476.03444336` | `5,302,823.8017221680` | https://eth.drpc.org, https://mainnet.gateway.tenderly.co Aave V3 Pool `getUserAccountData(address)` via Multicall3 at block `26674736` | 2026-12-20 15:09:10 PST to 2026-12-20 16:07:17 PST |
| 8 | `0x3207363359Ca0c11D11073aD48301E8c958B7910` | No | `1.022539522744285914` | `68,513,492.77681846` | `3,425,674.6388409230` | https://eth.drpc.org, https://mainnet.gateway.tenderly.co Aave V3 Pool `getUserAccountData(address)` via Multicall3 at block `26674736` | 2026-12-20 15:09:10 PST to 2026-12-20 16:07:17 PST |
| 9 | `0x40E93a52F6Af9fCD3b476aeDADD7FeABD9f7AbA8` | No | `1.067677400006382474` | `58,597,254.66643876` | `2,929,862.7333219380` | https://eth.drpc.org, https://mainnet.gateway.tenderly.co Aave V3 Pool `getUserAccountData(address)` via Multicall3 at block `26674736` | 2026-12-20 15:09:10 PST to 2026-12-20 16:07:17 PST |
| 10 | `0xCA686974913389D42F3C5F61010503DAccDb487a` | Yes | `1.018816656646534355` | `51,650,062.21839775` | `2,582,503.1109198875` | https://eth.drpc.org, https://mainnet.gateway.tenderly.co Aave V3 Pool `getUserAccountData(address)` via Multicall3 at block `26674736` | 2026-12-20 15:09:10 PST to 2026-12-20 16:07:17 PST |
| 11 | `0xf7462251C14d2fB83c7aB96367A7985423C83010` | No | `1.032998854884982885` | `47,313,720.04805173` | `2,365,686.0024025865` | https://eth.drpc.org, https://mainnet.gateway.tenderly.co Aave V3 Pool `getUserAccountData(address)` via Multicall3 at block `26674736` | 2026-12-20 15:09:10 PST to 2026-12-20 16:07:17 PST |
| 12 | `0xBA20c11a14C7f41589785cD6fc1809b03Bd58ECb` | No | `1.020940285298189562` | `41,921,448.17420657` | `2,096,072.4087103285` | https://eth.drpc.org, https://mainnet.gateway.tenderly.co Aave V3 Pool `getUserAccountData(address)` via Multicall3 at block `26674736` | 2026-12-20 15:09:10 PST to 2026-12-20 16:07:17 PST |
| 13 | `0x96F49d0e9724dFD8780fa667ac37A993f005CB94` | Yes | `1.060759573142623426` | `36,080,388.22989652` | `1,804,019.4114948260` | https://eth.drpc.org, https://mainnet.gateway.tenderly.co Aave V3 Pool `getUserAccountData(address)` via Multicall3 at block `26674736` | 2026-12-20 15:09:10 PST to 2026-12-20 16:07:17 PST |
| 14 | `0xd93814273b33DD33B32cD345225CfB65DEB048Dd` | No | `1.091434901203748695` | `30,633,296.86361877` | `1,531,664.8431809385` | https://eth.drpc.org, https://mainnet.gateway.tenderly.co Aave V3 Pool `getUserAccountData(address)` via Multicall3 at block `26674736` | 2026-12-20 15:09:10 PST to 2026-12-20 16:07:17 PST |
| 15 | `0x2E15D7AA0650dE1009710FDd45C3468d75AE1392` | Yes | `1.062997943300909928` | `27,900,903.93980132` | `1,395,045.1969900660` | https://eth.drpc.org, https://mainnet.gateway.tenderly.co Aave V3 Pool `getUserAccountData(address)` via Multicall3 at block `26674736` | 2026-12-20 15:09:10 PST to 2026-12-20 16:07:17 PST |
| 16 | `0x755013A759C6c56d95B687ef4B2b9864f3654e60` | No | `1.033616371531465112` | `26,498,986.17805052` | `1,324,949.3089025260` | https://eth.drpc.org, https://mainnet.gateway.tenderly.co Aave V3 Pool `getUserAccountData(address)` via Multicall3 at block `26674736` | 2026-12-20 15:09:10 PST to 2026-12-20 16:07:17 PST |
| 17 | `0x99e7a28793De26A45DB79dcD142e926e5D6EBd4f` | No | `1.062389452447253271` | `25,328,837.40648086` | `1,266,441.8703240430` | https://eth.drpc.org, https://mainnet.gateway.tenderly.co Aave V3 Pool `getUserAccountData(address)` via Multicall3 at block `26674736` | 2026-12-20 15:09:10 PST to 2026-12-20 16:07:17 PST |
| 18 | `0xD1A2d9DF5db842DA2Ee81075Fa441602B2352915` | No | `1.054028831299951902` | `23,013,640.59046811` | `1,150,682.0295234055` | https://eth.drpc.org, https://mainnet.gateway.tenderly.co Aave V3 Pool `getUserAccountData(address)` via Multicall3 at block `26674736` | 2026-12-20 15:09:10 PST to 2026-12-20 16:07:17 PST |
| 19 | `0x8CB04249117D37fB42F3C805c1a60CfE801A0f6E` | No | `1.045723728054522929` | `20,915,479.51863088` | `1,045,773.9759315440` | https://eth.drpc.org, https://mainnet.gateway.tenderly.co Aave V3 Pool `getUserAccountData(address)` via Multicall3 at block `26674736` | 2026-12-20 15:09:10 PST to 2026-12-20 16:07:17 PST |
| 20 | `0x42715bA91deDa3c692B9F540CEe2FBb4daE78bBB` | Yes | `1.023246789462000058` | `17,389,285.74126750` | `869,464.2870633750` | https://eth.drpc.org, https://mainnet.gateway.tenderly.co Aave V3 Pool `getUserAccountData(address)` via Multicall3 at block `26674736` | 2026-12-20 15:09:10 PST to 2026-12-20 16:07:17 PST |
| 21 | `0xdA43ccE1263C1B8c8bFacf517fc7dD19D7dD41Bd` | No | `1.016838008026299609` | `16,329,701.93598715` | `816,485.0967993575` | https://eth.drpc.org, https://mainnet.gateway.tenderly.co Aave V3 Pool `getUserAccountData(address)` via Multicall3 at block `26674736` | 2026-12-20 15:09:10 PST to 2026-12-20 16:07:17 PST |
| 22 | `0x31B7d5A2B1CE1871Dd642F6aeCC0Ef68d126B95A` | Yes | `1.058439858621108913` | `16,002,597.88473574` | `800,129.8942367870` | https://eth.drpc.org, https://mainnet.gateway.tenderly.co Aave V3 Pool `getUserAccountData(address)` via Multicall3 at block `26674736` | 2026-12-20 15:09:10 PST to 2026-12-20 16:07:17 PST |
| 23 | `0xee2826453A4Fd5AfeB7ceffeEF3fFA2320081268` | Yes | `1.019955170279328333` | `15,739,090.23267094` | `786,954.5116335470` | https://eth.drpc.org, https://mainnet.gateway.tenderly.co Aave V3 Pool `getUserAccountData(address)` via Multicall3 at block `26674736` | 2026-12-20 15:09:10 PST to 2026-12-20 16:07:17 PST |
| 24 | `0xBa5d9CC840745AeeeEEDaC5712e32F13AB8ea352` | No | `1.028642734058288774` | `12,950,815.77072724` | `647,540.7885363620` | https://eth.drpc.org, https://mainnet.gateway.tenderly.co Aave V3 Pool `getUserAccountData(address)` via Multicall3 at block `26674736` | 2026-12-20 15:09:10 PST to 2026-12-20 16:07:17 PST |
| 25 | `0x3b84D2ca0e7F68B6698f4920A0150a145794f42e` | No | `1.023405132685193120` | `12,875,132.61294276` | `643,756.6306471380` | https://eth.drpc.org, https://mainnet.gateway.tenderly.co Aave V3 Pool `getUserAccountData(address)` via Multicall3 at block `26674736` | 2026-12-20 15:09:10 PST to 2026-12-20 16:07:17 PST |

## 5. Failed Reads and Limits

- **RPC read failures:** `0` of `91,154` addresses failed.
- **Failure detail:** none. Every address in the borrower set returned `getUserAccountData` through the Multicall3 batches.
- **Full JSON:** `data/discovery/aave-full-mainnet-2026-12-20.json` holds every borrower with current debt, raw `healthFactor` and `totalDebtBase`, exact USD strings, bonus, watchlist flag, group totals, source attempts, coverage, range list and failures.
- **Scope:** the borrower set is every unique `onBehalfOf` in every Aave V3 Ethereum Pool `Borrow` event from deployment block `16291127` through the pinned head. Every address was then read at one pinned head block; addresses that repaid to zero debt are excluded from the borrower rows and counted only in the read totals.
- **Nominal bonus limit:** `debt * 0.05` is a screening metric. It ignores the close factor, asset-specific liquidation bonus, protocol fee, swap fee, slippage and gas.
- **No live mutation:** `data/liquidation-scout/watchlist.json` and Supabase were not modified. No signing key was read or printed and no transaction was built, signed or sent.

Scan run at 2026-12-20 16:07:17 PST America/Los_Angeles. Generated from the full JSON; the JSON is the source of every number in this page.

