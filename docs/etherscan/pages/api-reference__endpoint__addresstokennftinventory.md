# Get Address ERC721 Token Inventory by Contract

openapi/api-reference/endpoint/addresstokennftinventory.json GET /v2/api
Retrieves the ERC-721 token IDs owned by an address for a given NFT contract.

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
  "result": [
    {
      "TokenAddress": "0xed5af388653567af2f388e6224dc7c4b3241c544",
      "TokenId": "453"
    },
    {
      "TokenAddress": "0xed5af388653567af2f388e6224dc7c4b3241c544",
      "TokenId": "8160"
    }
  ]
}
```
