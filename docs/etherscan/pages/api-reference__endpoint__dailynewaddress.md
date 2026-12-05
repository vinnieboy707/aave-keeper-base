# Get Daily New Address Count

openapi/api-reference/endpoint/dailynewaddress.json GET /v2/api
Retrieves the daily count of newly created addresses.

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
      "newAddressCount": 54081
    },
    {
      "UTCDate": "2019-02-02",
      "unixTimeStamp": "1549065600",
      "newAddressCount": 65152
    }
  ]
}
```
