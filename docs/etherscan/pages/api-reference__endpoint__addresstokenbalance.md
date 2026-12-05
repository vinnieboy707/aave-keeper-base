# Get Address ERC20 Token Holding

openapi/api-reference/endpoint/addresstokenbalance.json GET /v2/api
Retrieves the list of ERC-20 tokens and balances held by a specified address.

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
      "TokenAddress": "0xffffffff2ba8f66d4e51811c5190992176930278",
      "TokenName": "Furucombo",
      "TokenSymbol": "COMBO",
      "TokenQuantity": "1861606940000000000",
      "TokenDivisor": "18",
      "TokenPriceUSD": "0.000891470000000000"
    },
    {
      "TokenAddress": "0x53a1e9912323b8016424d6287286e3b6de263f76",
      "TokenName": "PUTIN Token",
      "TokenSymbol": "PTT",
      "TokenQuantity": "3500000000000000000000",
      "TokenDivisor": "18",
      "TokenPriceUSD": "0.000000000000000000"
    }
  ]
}
```
