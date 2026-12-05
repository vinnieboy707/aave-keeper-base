# ERC20 Token Transfers Advanced Filter

openapi/api-reference/endpoint/advanced-filter-tokentx.json GET /v2/api
Retrieves ERC20 token transfers with advanced from and to address filtering.

Beta

Explore and preview data from our [Advanced Filter](https://etherscan.io/advanced-filter) page.

## Token reputation

Each transfer includes `statusRep`, a string representing the token's reputation, not the transaction's success or failure.

| Value | Reputation | Meaning |
| - | - | - |
| `"0"` | Unknown | The token's reputation is unknown. |
| `"1"` | Neutral | The token is categorized as neutral. This does not guarantee safety. |
| `"2"` | Unsafe | The token is categorized as unsafe. |

```json Example response theme={null}
{
  "status": "1",
  "message": "OK",
  "result": [
    {
      "blockNumber": "4730207",
      "timeStamp": "1513240363",
      "hash": "0xe8c208398bd5ae8e4c237658580db56a2a94dfa0ca382c99b776fa6e7d31d5b4",
      "nonce": "406",
      "blockHash": "0x022c5e6a3d2487a8ccf8946a2ffb74938bf8e5c8a3f6d91b41c56378a96b5c37",
      "from": "0x642ae78fafbb8032da552d619ad43f1d81e4dd7c",
      "contractAddress": "0x9f8f72aa9304c8b593d555f12ef6589cc3a579a2",
      "to": "0x4e83362442b8d1bec281594cea3050c8eb01311c",
      "value": "5901522149285533025181",
      "tokenName": "Maker",
      "tokenSymbol": "MKR",
      "tokenDecimal": "18",
      "statusRep": "1",
      "transactionIndex": "81",
      "gas": "940000",
      "gasPrice": "32010000000",
      "gasUsed": "77759",
      "cumulativeGasUsed": "2523379",
      "input": "deprecated",
      "methodId": "0xbe040fb0",
      "functionName": "redeem()",
      "confirmations": "18737452"
    }
  ]
}
```
