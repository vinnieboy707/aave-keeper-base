# Get Daily Block Count and Rewards

openapi/api-reference/endpoint/dailyblkcount.json GET /v2/api
Retrieves the daily count of mined blocks along with the corresponding block rewards.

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
      "blockCount": 4848,
      "blockRewards_Eth": "14929.464690870590355682"
    },
    {
      "UTCDate": "2019-02-02",
      "unixTimeStamp": "1549065600",
      "blockCount": 4935,
      "blockRewards_Eth": "15120.386084685869906669"
    }
  ]
}
```
