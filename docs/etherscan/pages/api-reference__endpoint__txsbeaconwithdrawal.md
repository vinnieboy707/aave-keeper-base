# Get Beacon Chain Withdrawals by Address

openapi/api-reference/endpoint/txsbeaconwithdrawal.json GET /v2/api
Retrieves beacon chain withdrawals, optionally filtered by address.

```json Example response theme={null}
{
  "status": "1",
  "message": "OK",
  "result": [
    {
      "withdrawalIndex": "13",
      "validatorIndex": "117823",
      "address": "0xb9d7934878b5fb9610b3fe8a5e441e8fad7e293f",
      "amount": "3402931175",
      "blockNumber": "17034877",
      "timestamp": "1681338599"
    }
  ]
}
```
