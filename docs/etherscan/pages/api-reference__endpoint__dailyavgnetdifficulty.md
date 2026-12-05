# Get Daily Average Network Difficulty

openapi/api-reference/endpoint/dailyavgnetdifficulty.json GET /v2/api
Returns the historical mining difficulty data of the network.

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
      "networkDifficulty": "2,408.028"
    },
    {
      "UTCDate": "2019-02-02",
      "unixTimeStamp": "1549065600",
      "networkDifficulty": "2,358.910"
    }
  ]
}
```
