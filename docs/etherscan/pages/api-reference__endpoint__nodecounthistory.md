# Get Historical Total Nodes Count

openapi/api-reference/endpoint/nodecounthistory.json GET /v2/api
Retrieves the historical daily count of discoverable Ethereum nodes.

Ethereum

> [!NOTE]
>
> This is a PRO endpoint, available to the [Standard Plan](/rate-limits) and above.

```json Example response theme={null}
{
  "status": "1",
  "message": "OK",
  "result": [
    {
      "UTCDate": "2026-02-01",
      "TotalNodeCount": "14161"
    },
    {
      "UTCDate": "2026-02-02",
      "TotalNodeCount": "13938"
    },
    {
      "UTCDate": "2026-02-03",
      "TotalNodeCount": "13617"
    }
  ]
}
```
