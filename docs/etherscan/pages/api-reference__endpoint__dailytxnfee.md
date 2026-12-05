# Get Daily Network Transaction Fee

openapi/api-reference/endpoint/dailytxnfee.json GET /v2/api
Retrieves the total transaction fees paid to miners each day.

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
      "transactionFee_Eth": "358.558440870590355682"
    },
    {
      "UTCDate": "2019-02-02",
      "unixTimeStamp": "1549065600",
      "transactionFee_Eth": "286.886084685869906669"
    }
  ]
}
```
