# Get Token Holder List by Contract Address

openapi/api-reference/endpoint/tokenholderlist.json GET /v2/api
Retrieves the current list of ERC-20 token holders and their token balances.

> [!NOTE]
>
> This is a PRO endpoint, available to the [Standard Plan](/rate-limits) and above

```json Example response theme={null}
{
  "status": "1",
  "message": "OK",
  "result": [
    {
      "TokenHolderAddress": "0xa5b7d615c99f011a22f16f5809890ca6900200a3",
      "TokenHolderQuantity": "2"
    },
    {
      "TokenHolderAddress": "0x0412a1d25fbdcabc536603198330021ccb13240b",
      "TokenHolderQuantity": "3385700"
    }
  ]
}
```
