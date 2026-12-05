# Get Ether Historical Price

openapi/api-reference/endpoint/ethdailyprice.json GET /v2/api
Returns the historical price data for 1 ETH.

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
      "value": "107.03"
    },
    {
      "UTCDate": "2019-02-02",
      "unixTimeStamp": "1549065600",
      "value": "111.00"
    }
  ]
}
```
