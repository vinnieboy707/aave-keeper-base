# Base Earn API: List Positions

Return an address's share balance and current asset value in every Base Earn vault.

Returns wallet-held shares and their current underlying-asset valuation. One row per vault in the catalog, including zero balances. For Upshift, shares already in the redemption queue are not included; see [Get Redemption](https://docs.base.org/sdks/base-earn/api-reference/get-redemption).

A valuation is not guaranteed withdrawal proceeds.

Positions work for Morpho and Upshift. To read one vault's position with claimable rewards, use [Get Position](https://docs.base.org/sdks/base-earn/api-reference/get-position). For a position's return over time, use [Get Earnings](https://docs.base.org/sdks/base-earn/api-reference/get-earnings).

Earnings for a position depend on third-party tracking and may be unavailable, especially for a new position. If your app shows earnings, treat a missing value as unavailable rather than zero, and fall back to showing the position's current `assets` value.

## Query Parameters

<ParamField query="address" type="string" required>
  The end user's wallet, as a 20-byte `0x` hex address.
</ParamField>

<RequestExample>

```bash cURL wrap
curl "https://api.base.org/earn/v1/lend/positions?address=0x742d35Cc6634C0532925a3b844Bc454e4438f44e"
```

```typescript TypeScript wrap
const { positions } = await earn("GET", `/lend/positions?address=${encodeURIComponent(address)}`);
const position = positions.find(p => p.vaultId === vault.vaultId);
```

```python Python wrap
positions = earn("GET", f"/lend/positions?address={address}")["positions"]
position = next((p for p in positions if p["vaultId"] == vault["vaultId"]), None)
```
</RequestExample>

<ResponseExample>
```json 200 lines expandable wrap
{
  "positions": [
    {
      "vaultId": "8d068ba8-072e-421c-b553-6cf989cefeec",
      "address": "0x742d35Cc6634C0532925a3b844Bc454e4438f44e",
      "network": "base",
      "asset": { "address": "0xcb585250f852C6c6bf90434AB21A00f02833a4af", "symbol": "cbXRP", "decimals": 6 },
      "share": { "address": "0xf7CF01e5d58b3F1Ba228920978c47B5B79b67bF4", "symbol": "upXRP", "decimals": 6 },
      "shares": "999682",
      "assets": "999999",
      "assetsAfterFee": "999996"
    },
    {
      "vaultId": "01a23de5-1ff9-7bbd-af0d-f534e0ea628b",
      "address": "0x742d35Cc6634C0532925a3b844Bc454e4438f44e",
      "network": "base",
      "asset": { "address": "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", "symbol": "USDC", "decimals": 6 },
      "share": { "address": "0x0C7Bca9e3DD98396fFFF130E5E03097e3701e815", "symbol": "steakUSDC", "decimals": 18 },
      "shares": "1000000000000000000",
      "assets": "1000060"
    }
  ],
  "nextPageToken": ""
}
```
</ResponseExample>

## Response Fields

<ResponseField name="shares" type="string">
  The wallet's share-token balance, in atomic units of the share token.
</ResponseField>

<ResponseField name="assets" type="string">
  The current value of `shares`, in atomic units of the asset.
</ResponseField>

<ResponseField name="assetsAfterFee" type="string">
  Upshift only. `assets` net of the vault\'s current withdrawal fee. Absence does not mean zero fees.
</ResponseField>
