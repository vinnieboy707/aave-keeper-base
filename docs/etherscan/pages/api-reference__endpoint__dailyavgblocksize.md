# Get Daily Average Block Size

openapi/api-reference/endpoint/dailyavgblocksize.json GET /v2/api
Retrieves the average daily block size over a specified date range.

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
      "blockSize_bytes": 20373
    },
    {
      "UTCDate": "2019-02-02",
      "unixTimeStamp": "1549065600",
      "blockSize_bytes": 17499
    }
  ]
}
```
