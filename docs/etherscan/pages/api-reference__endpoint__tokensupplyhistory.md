# Get Historical ERC20-Token TotalSupply by ContractAddress & BlockNo

openapi/api-reference/endpoint/tokensupplyhistory.json GET /v2/api
Returns the amount of an ERC-20 token in circulation at a certain block height.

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
  "result": "21265524714464"
}
```
