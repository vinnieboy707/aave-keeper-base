# Get Daily Average Gas Limit

openapi/api-reference/endpoint/dailyavggaslimit.json GET /v2/api
Retrieve daily average gas limit statistics.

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
      "gasLimit": "8001360"
    },
    {
      "UTCDate": "2019-02-02",
      "unixTimeStamp": "1549065600",
      "gasLimit": "8001269"
    }
  ]
}
```
