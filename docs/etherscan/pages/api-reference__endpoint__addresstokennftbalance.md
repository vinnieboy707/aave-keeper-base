# Get Address ERC721 Token Holding

openapi/api-reference/endpoint/addresstokennftbalance.json GET /v2/api
Retrieves the ERC-721 tokens and their quantities owned by a specific address.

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
      "TokenAddress": "0x26d85a13212433fe6a8381969c2b0db390a0b0ae",
      "TokenName": "Ten Years Of Ethereum",
      "TokenSymbol": "10YETH",
      "TokenQuantity": "1"
    }
  ]
}
```
