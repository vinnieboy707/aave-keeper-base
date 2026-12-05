# Get Daily Block Rewards

openapi/api-reference/endpoint/dailyblockrewards.json GET /v2/api
Retrieves the daily distribution of block rewards to miners.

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
      "blockRewards_Eth": "15300.65625"
    },
    {
      "UTCDate": "2019-02-02",
      "unixTimeStamp": "1549065600",
      "blockRewards_Eth": "15611.625"
    }
  ]
}
```
