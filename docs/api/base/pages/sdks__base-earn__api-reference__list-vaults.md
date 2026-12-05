# List Vaults

Return the Base Earn vault catalog with live onchain state, provider, withdrawal mode, token addresses, decimals, APY and TVL metrics where available, and incentive status.

Returns the catalog of enabled vaults with live onchain state. Use it to resolve the `vaultId` you send on writes, the vault's `provider` and `withdrawalMode`, token addresses and decimals, and each vault's APY, TVL, and incentive status where available. A missing field means the value is unavailable, never zero. To read one vault with its share price and totals, use [Get Vault](https://docs.base.org/sdks/base-earn/api-reference/get-vault).

For Morpho Earn, select a vault with `provider: "morpho"` and `withdrawalMode: "synchronous"`, then use its `vaultId` for deposits and withdrawals.

## Query Parameters

<ParamField query="network" type="string" required>
  Must be `base`.
</ParamField>

<RequestExample>

```bash cURL wrap
curl "https://api.base.org/earn/v1/lend/vaults?network=base"
```

```typescript TypeScript wrap
const { vaults } = await earn("GET", "/lend/vaults?network=base");
// configuredVaultId is the approved vault selected by your app or user.
const vault = vaults.find(v => v.vaultId === configuredVaultId &&
  v.provider === "morpho" && v.withdrawalMode === "synchronous");
if (!vault) throw new Error("Selected Morpho vault is not available");
```

```python Python wrap
vaults = earn("GET", "/lend/vaults?network=base")["vaults"]
vault = next((v for v in vaults if v["vaultId"] == configured_vault_id
              and v["provider"] == "morpho"
              and v["withdrawalMode"] == "synchronous"), None)
if vault is None:
    raise RuntimeError("Selected Morpho vault is not available")
```
</RequestExample>

<ResponseExample>
```json 200 lines expandable wrap
{
  "vaults": [
    {
      "vaultId": "8d068ba8-072e-421c-b553-6cf989cefeec",
      "network": "base",
      "name": "Clearstar cbXRP Yield Vault",
      "provider": "upshift",
      "withdrawalMode": "queued",
      "asset":  { "address": "0xcb585250f852C6c6bf90434AB21A00f02833a4af", "symbol": "cbXRP", "decimals": 6 },
      "share":  { "address": "0xf7CF01e5d58b3F1Ba228920978c47B5B79b67bF4", "symbol": "upXRP", "decimals": 6 },
      "vaultAddress": "0x2c4198361F5aF870EC2bE0fffe243610cDe7F84b",
      "depositsPaused": false,
      "withdrawalsPaused": false,
      "redemptionLagSeconds": "259200",
      "incentives": { "available": true, "stale": false, "campaigns": [] },
      "metrics": {
        "apy": {
          "oneHour":   { "totalBps": 0,   "baseBps": 0,   "rewardBps": 0 },
          "oneDay":    { "totalBps": 0,   "baseBps": 0,   "rewardBps": 0 },
          "sevenDay":  { "totalBps": 110, "baseBps": 110, "rewardBps": 0 },
          "thirtyDay": { "totalBps": 188, "baseBps": 121, "rewardBps": 67 },
          "updatedAt": "2026-11-29T22:00:00Z"
        },
        "tvlUsd": "1004410",
        "tvlUnderlying": "1079241831001",
        "tvlUpdatedAt": "2026-11-29T22:00:00Z"
      }
    },
    {
      "vaultId": "01a23de5-1ff9-7bbd-af0d-f534e0ea628b",
      "network": "base",
      "name": "steakUSDC",
      "provider": "morpho",
      "withdrawalMode": "synchronous",
      "asset":  { "address": "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", "symbol": "USDC", "decimals": 6 },
      "share":  { "address": "0x0C7Bca9e3DD98396fFFF130E5E03097e3701e815", "symbol": "steakUSDC", "decimals": 18 },
      "vaultAddress": "0x0C7Bca9e3DD98396fFFF130E5E03097e3701e815",
      "metrics": {
        "apy": {
          "oneHour":   { "totalBps": 325, "baseBps": 325, "rewardBps": 0 },
          "oneDay":    { "totalBps": 308, "baseBps": 308, "rewardBps": 0 },
          "sevenDay":  { "totalBps": 324, "baseBps": 324, "rewardBps": 0 },
          "thirtyDay": { "totalBps": 361, "baseBps": 361, "rewardBps": 0 },
          "updatedAt": "2026-12-04T17:00:00Z"
        }
      }
    }
  ],
  "nextPageToken": ""
}
```
</ResponseExample>

The TypeScript and Python examples use the `earn()` helper from [Call the API](https://docs.base.org/sdks/base-earn/call-the-api). Response examples use illustrative values; never submit them as transactions.

## Response Fields

<ResponseField name="vaultId" type="string">
  The identifier returned by discovery. Use it unchanged in API requests; it is not a contract address.
</ResponseField>

<ResponseField name="provider" type="string">
  `morpho` or `upshift`.
</ResponseField>

<ResponseField name="withdrawalMode" type="string">
  `synchronous` (Morpho) uses [Withdraw](https://docs.base.org/sdks/base-earn/api-reference/withdraw). `queued` (Upshift) uses [Request Withdraw](https://docs.base.org/sdks/base-earn/api-reference/request-withdraw) and [Claim](https://docs.base.org/sdks/base-earn/api-reference/claim).
</ResponseField>

<ResponseField name="asset" type="object">
  The deposit token\'s `address`, `symbol`, and `decimals`. USDC uses 6 decimals.
</ResponseField>

<ResponseField name="share" type="object">
  The share token\'s `address`, `symbol`, and `decimals`. Share decimals can differ from the asset\'s; read both independently from discovery.
</ResponseField>

<ResponseField name="vaultAddress" type="string">
  The vault contract address. For this Morpho integration, it is also the share-token address.
</ResponseField>

<ResponseField name="metrics.apy" type="object">
  APY over four trailing windows: `oneHour`, `oneDay`, `sevenDay`, and `thirtyDay`. Each window has `totalBps`, `baseBps`, and `rewardBps`, all integers in basis points (100 = 1%). `totalBps` is `baseBps` plus `rewardBps`. `updatedAt` is the ISO 8601 UTC time the APY values were computed.
</ResponseField>

<ResponseField name="metrics.tvlUsd, metrics.tvlUnderlying, metrics.tvlUpdatedAt" type="string">
  Total value locked in the vault. `tvlUsd` is the USD value. `tvlUnderlying` is the amount in the asset's smallest unit; divide by `10 ** asset.decimals` for a token amount. `tvlUpdatedAt` is the ISO 8601 UTC time of the TVL reading. Both TVL values are decimal strings. Morpho rows don't currently include TVL; a missing value means unavailable, never zero.
</ResponseField>

<ResponseField name="incentives" type="object">
  The vault's incentive status: `available` and `stale` are booleans, and `campaigns` is an array that can be empty. Morpho rows don't currently include `incentives`.
</ResponseField>

<ResponseField name="depositsPaused, withdrawalsPaused, redemptionLagSeconds" type="Upshift only">
  Morpho omits Upshift\'s `assetsAfterFee`, `depositsPaused`, `withdrawalsPaused` and `redemptionLagSeconds`. Absence does not mean zero fees or guaranteed availability.
</ResponseField>
