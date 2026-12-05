# eth_getTransactionReceipt

openapi/api-reference/endpoint/ethgettransactionreceipt.json GET /v2/api
Get the receipt of a transaction by hash.

No API key? The keyless Etherscan MCP server (`https://mcp-keyless.etherscan.io/mcp`, Streamable HTTP, no authentication, rate limited) serves this data as the `get_transaction_receipt` tool. It takes the same `chainid` parameter and returns the same result data. See [Etherscan MCP](/build-with-ai/mcp) for setup and limits.

```json Example response theme={null}
{
  "jsonrpc": "2.0",
  "id": 1,
  "result": {
    "blockHash": "0x07c17710dbb7514e92341c9f83b4aab700c5dba7c4fb98caadd7926a32e47799",
    "blockNumber": "0xcf2427",
    "contractAddress": null,
    "cumulativeGasUsed": "0xeb67d5",
    "effectiveGasPrice": "0x1a96b24c26",
    "from": "0x292f04a44506c2fd49bac032e1ca148c35a478c8",
    "gasUsed": "0xb41d",
    "logs": [
      {
        "address": "0xdac17f958d2ee523a2206206994597c13d831ec7",
        "topics": [
          "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef",
          "0x000000000000000000000000292f04a44506c2fd49bac032e1ca148c35a478c8",
          "0x000000000000000000000000ab6960a6511ff18ed8b8c012cb91c7f637947fc0"
        ],
        "data": "0x00000000000000000000000000000000000000000000000000000000013f81a6",
        "blockNumber": "0xcf2427",
        "transactionHash": "0xadb8aec59e80db99811ac4a0235efa3e45da32928bcff557998552250fa672eb",
        "transactionIndex": "0x122",
        "blockHash": "0x07c17710dbb7514e92341c9f83b4aab700c5dba7c4fb98caadd7926a32e47799",
        "logIndex": "0xdb",
        "removed": false
      }
    ],
    "logsBloom": "0x0000000000000000000000000000000000000000000000000000000000000400000000000400000000000000000001000000000000000000000000000000000000000000000000000000000800000000000000000000000080000000000000000000000000000000000000000000000000000000000000000000001000000000110000000000000000000000000000000000000000000000000000000200100000000000000000000000000080000000000000000000000000000000000000000000000000200000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000",
    "status": "0x1",
    "to": "0xdac17f958d2ee523a2206206994597c13d831ec7",
    "transactionHash": "0xadb8aec59e80db99811ac4a0235efa3e45da32928bcff557998552250fa672eb",
    "transactionIndex": "0x122",
    "type": "0x2"
  }
}
```
