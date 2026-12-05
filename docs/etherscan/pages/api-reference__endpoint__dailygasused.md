# Get Ethereum Daily Total Gas Used

openapi/api-reference/endpoint/dailygasused.json GET /v2/api
Retrieves the total daily gas usage for transactions within the network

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
      "gasUsed": "32761450415"
    },
    {
      "UTCDate": "2019-02-02",
      "unixTimeStamp": "1549065600",
      "gasUsed": "30168904532"
    }
  ]
}
```
