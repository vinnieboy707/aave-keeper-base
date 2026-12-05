# Get Metadata for an Address

openapi/api-reference/endpoint/getaddresstag.json GET /v2/api
Get nametags and metadata for the specified address.

> [!NOTE]
>
> This is a PRO+ endpoint and is available exclusively to the [Pro Plus plan](https://etherscan.io/api/pricing).

> [!WARNING]
>
> This endpoint is throttled to **2 calls/second** regardless of API Pro tier.

```json Example response theme={null}
{
   "status":"1",
   "message":"OK",
   "result":[
      {
         "address":"0xa9d1e08c7793af67e9d92fe308d5697fb81d3e43",
         "nametag":"Coinbase 10",
         "internal_nametag":"",
         "url":"https://coinbase.com",
         "shortdescription":"",
         "notes_1":"",
         "notes_2":"",
         "labels":[
            "Coinbase",
            "Exchange"
         ],
         "labels_slug":[
            "coinbase",
            "exchange"
         ],
         "reputation":0,
         "other_attributes":[
            
         ],
         "lastupdatedtimestamp":1721899658
      }
   ]
}
```
