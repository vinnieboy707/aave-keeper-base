# Get Block Transaction Counts by Block Number

openapi/api-reference/endpoint/getblocktxnscount.json GET /v2/api
Retrieves transaction counts for a specified Ethereum block.

Ethereum

```json Example response theme={null}
{
  "status": "1",
  "message": "OK",
  "result": {
    "block": 24884529,
    "txsCount": 87,
    "internalTxsCount": 55,
    "erc20TxsCount": 103,
    "erc721TxsCount": 1,
    "erc1155TxsCount": 0
  }
}
```
