# Get Historical ERC20-Token Account Balance by BlockNo

openapi/api-reference/endpoint/tokenbalancehistory.json GET /v2/api
Retrieves the ERC-20 token balance for a specified address at a given block height.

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
  "result": "135499"
}
```
