# Internal Transactions Advanced Filter

openapi/api-reference/endpoint/advanced-filter-txlistinternal.json GET /v2/api
Retrieves Internal Transactions with advanced from and to address filtering.

Beta

Explore and preview data from our [Advanced Filter](https://etherscan.io/advanced-filter) page.

```json Example response theme={null}
{
   "status":"1",
   "message":"OK",
   "result":[
      {
         "blockNumber":"2535368",
         "timeStamp":"1477837690",
         "hash":"0x8a1a9989bda84f80143181a68bc137ecefa64d0d4ebde45dd94fc0cf49e70cb6",
         "from":"0x20d42f2e99a421147acf198d775395cac2e8b03d",
         "to":"",
         "value":"0",
         "contractAddress":"0x2c1ba59d6f58433fb1eaee7d20b26ed83bda51a3",
         "input":"",
         "type":"create",
         "gas":"254791",
         "gasUsed":"46750",
         "traceId":"0",
         "isError":"0",
         "errCode":""
      }
   ]
}
```
