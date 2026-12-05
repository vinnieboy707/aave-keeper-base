# Get Token Info by ContractAddress

openapi/api-reference/endpoint/tokeninfo.json GET /v2/api
Retrieves project details and social media links for an ERC-20/ERC-721/ERC-1155 token.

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
      "contractAddress": "0x0e3a2a1f2146d86a604adc220b4967a898d7fe07",
      "tokenName": "Gods Unchained Cards",
      "symbol": "CARD",
      "divisor": "0",
      "tokenType": "ERC721",
      "totalSupply": "6972003",
      "blueCheckmark": "true",
      "description": "A TCG on the Ethereum blockchain that uses NFT's to bring real ownership to in-game assets.",
      "website": "https://godsunchained.com/",
      "email": "",
      "blog": "https://medium.com/@fuelgames",
      "reddit": "https://www.reddit.com/r/GodsUnchained/",
      "slack": "",
      "facebook": "https://www.facebook.com/godsunchained/",
      "twitter": "https://twitter.com/godsunchained",
      "bitcointalk": "",
      "github": "",
      "telegram": "",
      "wechat": "",
      "linkedin": "",
      "discord": "https://discordapp.com/invite/DKGr2pW",
      "whitepaper": "",
      "tokenPriceUSD": "0.000000000000000000",
      "image": ""
    }
  ]
}
```
