# Get Daily Network Utilization

openapi/api-reference/endpoint/dailynetutilization.json GET /v2/api
Retrieves the daily average percentage of gas used relative to the gas limit.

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
      "networkUtilization": "0.8464"
    },
    {
      "UTCDate": "2019-02-02",
      "unixTimeStamp": "1549065600",
      "networkUtilization": "0.7687"
    }
  ]
}
```
