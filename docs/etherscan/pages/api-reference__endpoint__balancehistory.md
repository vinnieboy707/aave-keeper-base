# Get Historical Native Balance for an Address

openapi/api-reference/endpoint/balancehistory.json GET /v2/api
Retrieves the balance of a specified address at a given block height.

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
  "result": "610538078574759898951277"
}
```
