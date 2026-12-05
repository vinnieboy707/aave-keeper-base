# Get Daily Average Gas Price

openapi/api-reference/endpoint/dailyavggasprice.json GET /v2/api
Retrieve daily average gas price statistics.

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
      "maxGasPrice_Wei": "60814303896257",
      "minGasPrice_Wei": "432495",
      "avgGasPrice_Wei": "13234562600"
    },
    {
      "UTCDate": "2019-02-02",
      "unixTimeStamp": "1549065600",
      "maxGasPrice_Wei": "20000000000000",
      "minGasPrice_Wei": "2352",
      "avgGasPrice_Wei": "12000569516"
    }
  ]
}
```
