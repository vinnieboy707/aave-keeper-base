# Get Top Token Holders

openapi/api-reference/endpoint/topholders.json GET /v2/api
Returns the list of top holders for a specified ERC-20 token.

> [!NOTE]
>
> This is a PRO endpoint, available to the [Standard Plan](/rate-limits) and above.

> [!WARNING]
>
> This endpoint is throttled to **2 calls/second** regardless of API Pro tier.

Gnosis (100) and MegaETH (4326) are not supported yet.

![Token holders](https://mintcdn.com/etherscan/_gIsWVKPgcVhiZQW/images/features/holders.png?fit=max\&auto=format\&n=_gIsWVKPgcVhiZQW\&q=85\&s=9e6457139c74e1173d79e860ae4c9b08)

```json Example response theme={null}
{
  "status": "1",
  "message": "Ok",
  "result": [
    {
      "TokenHolderAddress": "0x4da27a545c0c5b758a6ba100e3a049001de870f5",
      "TokenHolderQuantity": "2696124.3026660371030000",
      "TokenHolderAddressType": "C"
    },
    {
      "TokenHolderAddress": "0xa700b4eb416be35b2911fd5dee80678ff64ff6c9",
      "TokenHolderQuantity": "1650828.8050095955930000",
      "TokenHolderAddressType": "C"
    }
  ]
}
```
