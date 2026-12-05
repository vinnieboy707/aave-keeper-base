# Get Daily Transaction Count

openapi/api-reference/endpoint/dailytx.json GET /v2/api
Retrieves the daily number of transactions executed in the blockchain.

> [!NOTE]
>
> This is a PRO endpoint, available to the [Standard Plan](/rate-limits) and above

```json Example response theme={null}
{
  "status": "1",
  "message": "OK",
  "result": [
    {
      "UTCDate": "2019-02-01",
      "unixTimeStamp": "1548979200",
      "transactionCount": 498856
    },
    {
      "UTCDate": "2019-02-02",
      "unixTimeStamp": "1549065600",
      "transactionCount": 450314
    }
  ]
}
```
