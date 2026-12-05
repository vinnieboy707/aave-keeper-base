# Get Ethereum Nodes Size

openapi/api-reference/endpoint/chainsize.json GET /v2/api
Retrieves the total size of the Ethereum blockchain, in bytes, within a specified date range.

```json Example response theme={null}
{
  "status": "1",
  "message": "OK",
  "result": [
    {
      "blockNumber": "7156164",
      "chainTimeStamp": "2019-02-01",
      "chainSize": "184726421279",
      "clientType": "Geth",
      "syncMode": "Default"
    },
    {
      "blockNumber": "7161012",
      "chainTimeStamp": "2019-02-02",
      "chainSize": "184726654448",
      "clientType": "Geth",
      "syncMode": "Default"
    }
  ]
}
```
