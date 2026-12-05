# Base Earn API: Deposit

Build the approve and deposit calls to put an asset into a Morpho or Upshift vault on Base.

Builds the calls to deposit `assets` into any enabled vault: usually an ERC-20 `approve` on the asset followed by the vault deposit. For vaults other than Morpho, the approve is omitted when the allowance already covers the amount, and a zero-reset approve is prepended for tokens that need it, so expect one to three calls. Execute them all, in order. See [Execute Calls in a Wallet](https://docs.base.org/sdks/base-earn/execute-calls).

A Morpho deposit returns two calls, a USDC `approve` and then `deposit` on the vault, plus `capabilities.dataSuffix`. Submit the calls as one batch and pass `dataSuffix` through the wallet's `dataSuffix` capability so the deposit keeps its builder code attribution.

The approve-based deposit path does not accept `maxSlippageBps` and does not enforce a deposit slippage guard. Do not present estimated shares as a guaranteed minimum. Preserve all returned approval targets and calls.

## Body Parameters

<ParamField body="address" type="string" required>
  The end user's wallet, owner and receiver.
</ParamField>

<ParamField body="vaultId" type="string" required>
  The approved ID from [discovery](https://docs.base.org/sdks/base-earn/api-reference/list-vaults).
</ParamField>

<ParamField body="assets" type="string" required>
  Positive amount in the asset's atomic units. USDC uses 6 decimals, so `"1000000"` is 1 USDC.
</ParamField>

<ParamField body="builderCode" type="string" required>
  Required. The registered builder code for your app.
</ParamField>

<RequestExample>

```bash cURL lines expandable wrap
curl -X POST "https://api.base.org/earn/v1/lend/deposit" \
  -H 'Content-Type: application/json' \
  -d '{
  "address": "<wallet_address>",
  "vaultId": "<morpho_vault_id>",
  "assets": "1000000",
  "builderCode": "your_registered_builder_code"
}'
```

```typescript TypeScript wrap
const batch = await earn("POST", "/lend/deposit", {
  address, vaultId: vault.vaultId,
  assets: (1n * 10n ** BigInt(vault.asset.decimals)).toString(),
  ...attribution,
});
// Pass the batch to the user's wallet. See Executing calls.
await execute(batch);
```

```python Python wrap
batch = earn("POST", "/lend/deposit", {
    "address": address, "vaultId": vault["vaultId"],
    "assets": str(10 ** vault["asset"]["decimals"]), **attribution,
})
# Your wallet integration signs, submits and checks receipts.
execute(batch)
```
</RequestExample>

<ResponseExample>
```json 200 (Morpho) lines expandable wrap
{
  "version": "2.0.0",
  "from": "0x742d35Cc6634C0532925a3b844Bc454e4438f44e",
  "chainId": "0x2105",
  "calls": [
    { "to": "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", "value": "0", "data": "0x095ea7b3…" },
    { "to": "0x0C7Bca9e3DD98396fFFF130E5E03097e3701e815", "value": "0", "data": "0x6e553f65…" }
  ],
  "capabilities": {
    "dataSuffix": "0xa26161…8021"
  }
}
```

```json 200 (Upshift) lines expandable wrap
{
  "version": "2.0.0",
  "from": "0x742d35Cc6634C0532925a3b844Bc454e4438f44e",
  "chainId": "0x2105",
  "calls": [
    { "to": "0xcb585250f852C6c6bf90434AB21A00f02833a4af", "value": "0", "data": "0x095ea7b3…" },
    { "to": "0x2c4198361F5aF870EC2bE0fffe243610cDe7F84b", "value": "0", "data": "0xf45346dc…" }
  ]
}
```
</ResponseExample>

The examples use `earn()` and `attribution` from [Call the API](https://docs.base.org/sdks/base-earn/call-the-api).
