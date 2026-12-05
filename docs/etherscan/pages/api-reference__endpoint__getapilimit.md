# Get API Usage

openapi/api-reference/endpoint/getapilimit.json GET /v2/api
Returns your current API credit usage and limit for the interval.

```json Example response theme={null}
{
  "status": "1",
  "message": "OK",
  "result": {
    "creditsUsed": 22,
    "creditsAvailable": 1499978,
    "creditLimit": 1500000,
    "limitInterval": "daily",
    "intervalExpiryTimespan": "08:42:34"
  }
}
```
