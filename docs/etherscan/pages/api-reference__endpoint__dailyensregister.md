# Get Daily ENS Registration Count

openapi/api-reference/endpoint/dailyensregister.json GET /v2/api
Retrieves the daily count of ENS registrations on Ethereum.

Ethereum

> [!NOTE]
>
> This is a PRO endpoint, available to the [Standard Plan](/rate-limits) and above.

```json Example response theme={null}
{
  "status": "1",
  "message": "OK",
  "result": [
    {
      "UTCDate": "2026-02-01",
      "unixTimeStamp": "1769904000",
      "ensRegistrationCount": 14
    },
    {
      "UTCDate": "2026-02-02",
      "unixTimeStamp": "1769990400",
      "ensRegistrationCount": 7
    },
    {
      "UTCDate": "2026-02-03",
      "unixTimeStamp": "1770076800",
      "ensRegistrationCount": 5
    }
  ]
}
```
