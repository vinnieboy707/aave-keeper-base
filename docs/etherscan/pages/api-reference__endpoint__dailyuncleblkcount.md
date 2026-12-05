# Get Daily Uncle Block Count and Rewards

openapi/api-reference/endpoint/dailyuncleblkcount.json GET /v2/api
Returns the daily count of Uncle blocks mined and their associated rewards.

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
      "uncleBlockCount": 287,
      "uncleBlockRewards_Eth": "729.75"
    },
    {
      "UTCDate": "2019-02-02",
      "unixTimeStamp": "1549065600",
      "uncleBlockCount": 304,
      "uncleBlockRewards_Eth": "778.125"
    }
  ]
}
```
