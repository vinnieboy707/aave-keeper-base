# Get Internal Transactions by Block Range

openapi/api-reference/endpoint/txlistinternal-blockrange.json GET /v2/api
Returns internal transactions within a specified block range, with optional pagination.

> [!NOTE]
>
> This is a PRO endpoint, available to the [Standard Plan](/rate-limits) and above

```json Example response theme={null}
{
  "status": "1",
  "message": "OK",
  "result": [
    {
      "blockNumber": "13481773",
      "timeStamp": "1635100060",
      "hash": "0x8b440f5ec0e986589517b131c5b75e921f2768b9912f028d2cdb009d759036ab",
      "from": "0x3909336de913344701c6f096502d26208210b39f",
      "to": "0xff62dfadca3b5643d0b283571fe154d886580c0c",
      "value": "1159078546481168231",
      "contractAddress": "",
      "input": "",
      "type": "call",
      "gas": "101300",
      "gasUsed": "13898",
      "traceId": "3",
      "isError": "0",
      "errCode": ""
    }
  ]
}
```
