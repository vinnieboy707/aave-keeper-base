# Get Daily Average Block Time

openapi/api-reference/endpoint/dailyavgblocktime.json GET /v2/api
Retrieves the daily average time taken to successfully mine a block.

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
      "blockTime_sec": "17.67"
    },
    {
      "UTCDate": "2019-02-02",
      "unixTimeStamp": "1549065600",
      "blockTime_sec": "17.41"
    }
  ]
}
```
