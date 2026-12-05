# Get Native Balance for Multiple Addresses

openapi/api-reference/endpoint/balancemulti.json GET /v2/api
Retrieves the native token balance held by multiple addresses in a single call.

```json Example response theme={null}
{
   "status":"1",
   "message":"OK",
   "result":[
      {
         "account":"0xddbd2b932c763ba5b1b7ae3b362eac3e8d40121a",
         "balance":"40891631566070000000000"
      },
      {
         "account":"0x63a9975ba31b0b9626b34300f7f627147df1f526",
         "balance":"332567136222827062478"
      },
      {
         "account":"0x198ef1ec325a96cc354c7266a038be8b5c558f67",
         "balance":"12005264493462223951724"
      }
   ]
}
```
