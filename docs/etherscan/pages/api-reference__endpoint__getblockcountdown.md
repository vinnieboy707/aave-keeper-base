# Get Estimated Block Countdown by Block Number

openapi/api-reference/endpoint/getblockcountdown.json GET /v2/api
Retrieves the estimated time, in seconds, until a specified block is mined.

```json Example response theme={null}
{
  "status":"1",
  "message":"OK",
  "result":{
    "CurrentBlock":"25788160",
    "CountdownBlock":"25789159",
    "RemainingBlock":"999",
    "EstimateTimeInSec":"12003.0"
  }
}
```
