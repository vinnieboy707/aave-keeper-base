# Base Earn API: Get Earnings

Return an address's earnings in one Base Earn vault for its lifetime, the last 7 or 30 days, or a custom period, with claimable rewards and current value.

Returns an address's earnings in one vault: the return to date, the return for a period, claimable rewards, and the position's current value.

Earnings depend on third-party tracking and may be unavailable, especially for a new position. A missing field means the value is unavailable, never zero. An unknown `vaultId` returns `404`.

## Path Parameters

<ParamField path="vaultId" type="string" required>
  The vault identifier from [discovery](https://docs.base.org/sdks/base-earn/api-reference/list-vaults).
</ParamField>

<ParamField path="address" type="string" required>
  The end user's wallet, as a 20-byte `0x` hex address.
</ParamField>

## Query Parameters

<ParamField query="period" type="string" default="lifetime">
  `lifetime`, `7d`, `30d` or `custom`. Defaults to `lifetime`.
</ParamField>

<ParamField query="start" type="string">
  Required with `period=custom`. An RFC 3339 timestamp with whole seconds, such as `2026-11-01T00:00:00Z`. Sending `start` or `end` with any other period returns `400`.
</ParamField>

<ParamField query="end" type="string">
  Optional with `period=custom`. An RFC 3339 timestamp with whole seconds.
</ParamField>

<RequestExample>

```bash cURL wrap
curl "https://api.base.org/earn/v1/lend/vaults/01a23de5-1ff9-7bbd-af0d-f534e0ea628b/earnings/0x742d35Cc6634C0532925a3b844Bc454e4438f44e?period=7d"
```

```typescript TypeScript wrap
const earnings = await earn(
  "GET",
  `/lend/vaults/${encodeURIComponent(vaultId)}/earnings/${encodeURIComponent(address)}?period=7d`,
);
if (!earnings.earningsAvailable) {
  // Show earnings as unavailable, not as zero.
}
```

```python Python wrap
earnings = earn("GET", f"/lend/vaults/{vault_id}/earnings/{address}?period=7d")
if not earnings["earningsAvailable"]:
    pass  # Show earnings as unavailable, not as zero.
```
</RequestExample>

<ResponseExample>
```json 200 (no earnings data) lines expandable wrap
{
  "vaultId": "01a23de5-1ff9-7bbd-af0d-f534e0ea628b",
  "address": "0x742d35Cc6634C0532925a3b844Bc454e4438f44e",
  "network": "base",
  "period": "7d",
  "earningsAvailable": false,
  "claimableRewards": [],
  "periodReturn": {
    "available": false,
    "start": "2026-11-27T19:00:00Z",
    "end": "2026-12-04T19:00:00Z"
  },
  "currentValue": {
    "token": { "address": "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", "symbol": "USDC", "decimals": 6 },
    "amount": "0"
  }
}
```
</ResponseExample>

The TypeScript and Python examples use the `earn()` helper from [Call the API](https://docs.base.org/sdks/base-earn/call-the-api).

## Response Fields

<ResponseField name="earningsAvailable" type="boolean">
  `false` when there is no earnings data for this address and vault.
</ResponseField>

<ResponseField name="returnToDate" type="object">
  The position's return since the first deposit, as an [amount](#amounts).
</ResponseField>

<ResponseField name="periodReturn" type="object">
  The return for the requested period. Absent for `lifetime`.

  <Expandable title="properties">
    <ResponseField name="available" type="boolean">
      Whether the period return is available.
    </ResponseField>
    <ResponseField name="amount" type="object">
      The return for the period, as an [amount](#amounts).
    </ResponseField>
    <ResponseField name="start" type="string">
      Start of the period, as an RFC 3339 timestamp.
    </ResponseField>
    <ResponseField name="end" type="string">
      End of the period, as an RFC 3339 timestamp.
    </ResponseField>
  </Expandable>
</ResponseField>

<ResponseField name="claimableRewards" type="array">
  Rewards the address can claim now, as [amounts](#amounts).
</ResponseField>

<ResponseField name="currentValue" type="object">
  The position's current value, as an [amount](#amounts).
</ResponseField>

<ResponseField name="fetchedAt" type="string">
  When the earnings data was fetched, as an RFC 3339 timestamp.
</ResponseField>

### Amounts

Each amount is an object with these fields:

<ResponseField name="token" type="object">
  The token's `address`, `symbol` and `decimals`.
</ResponseField>

<ResponseField name="amount" type="string">
  The amount in the token's atomic units. It can be negative.
</ResponseField>

<ResponseField name="amountUsd" type="string">
  The amount in USD. Absent when no price is available.
</ResponseField>
