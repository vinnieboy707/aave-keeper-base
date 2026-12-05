# Get Daily Average Network Hash Rate

openapi/api-reference/endpoint/dailyavghashrate.json GET /v2/api
Retrieves the historical hash rate, reflecting the processing power of the network over time.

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
      "networkHashRate": "143116.0140"
    },
    {
      "UTCDate": "2019-02-02",
      "unixTimeStamp": "1549065600",
      "networkHashRate": "143036.2313"
    }
  ]
}
```
