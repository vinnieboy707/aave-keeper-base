# Get Address Funded By

openapi/api-reference/endpoint/fundedby.json GET /v2/api
Retrieves the address and transaction that first funded a specific EOA address, useful for tracing fund origins. Not available to contract addresses.

> [!NOTE]
>
> This is a PRO endpoint, available to the [Standard Plan](/rate-limits) and above

> [!WARNING]
>
> This endpoint is throttled to **2 calls/second** regardless of API Pro tier.

```json Example response theme={null}
{
  "status": "1",
  "message": "OK",
  "result": {
    "block": 53708500,
    "timeStamp": "1708349932",
    "fundingAddress": "0x6969174fd72466430a46e18234d0b530c9fd5f49",
    "fundingTxn": "0xbc0ca4a67eb1555920552246409626cd60df01314dd2bcdb99718b506d9c9946",
    "value": "1000000000000000"
  }
}
```
