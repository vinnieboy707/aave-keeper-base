# Base Earn API: Claim

Build the claim call that pays out a matured Upshift redemption to the user's address.

<Note>
Upshift vaults only (`withdrawalMode: "queued"`). Sending a Morpho vault to this endpoint returns `400`. For Morpho, use [Withdraw](https://docs.base.org/sdks/base-earn/api-reference/withdraw).
</Note>

Builds the `claim` call for a matured queue entry. The vault pays out everything queued for that date to `address`. The API simulates the claim first, so a premature or empty claim returns `422` with the reason.

## Body Parameters

<ParamField body="address" type="string" required>
  The share holder and receiver of the claim.
</ParamField>

<ParamField body="vaultId" type="string" required>
  From the approved [vault catalog](https://docs.base.org/sdks/base-earn/api-reference/list-vaults).
</ParamField>

<ParamField body="claimDate" type="string" required>
  The UTC queue date you confirmed and persisted from the mined request-withdraw transaction, formatted as `YYYY-MM-DD`.
</ParamField>

<ParamField body="builderCode" type="string" required>
  Required. The registered builder code for your app.
</ParamField>

<RequestExample>

```bash cURL wrap
curl -X POST -H "Content-Type: application/json" \
  -d '{"address":"0x742d35Cc6634C0532925a3b844Bc454e4438f44e","vaultId":"8d068ba8-072e-421c-b553-6cf989cefeec","claimDate":"2026-10-05","builderCode":"your_registered_builder_code"}' \
  "https://api.base.org/earn/v1/lend/claim"
```

```typescript TypeScript wrap
const batch = await earn("POST", "/lend/claim", {
  address, vaultId: vault.vaultId, claimDate, builderCode: "your_registered_builder_code",
});
```

```python Python wrap
batch = earn("POST", "/lend/claim", {
    "address": address, "vaultId": vault["vaultId"], "claimDate": claim_date, "builderCode": "your_registered_builder_code",
})
```
</RequestExample>

<ResponseExample>
```json 200 lines expandable wrap
{
  "version": "2.0.0",
  "from": "0x742d35Cc6634C0532925a3b844Bc454e4438f44e",
  "chainId": "0x2105",
  "calls": [
    { "to": "0x2c4198361F5aF870EC2bE0fffe243610cDe7F84b", "value": "0", "data": "0xb3c9e83d…" }
  ]
}
```
</ResponseExample>
