# Get Internal Transactions by Transaction Hash

openapi/api-reference/endpoint/txlistinternal-txhash.json GET /v2/api
Retrieves the list of internal transactions executed within a specific transaction.

No API key? The keyless Etherscan MCP server (`https://mcp-keyless.etherscan.io/mcp`, Streamable HTTP, no authentication, rate limited) serves this data as the `get_internal_transactions` tool. It takes the same `chainid` parameter and returns the same result data. Pass `txhash`. See [Etherscan MCP](/build-with-ai/mcp) for setup and limits.

```json Example response theme={null}
{
  "status": "1",
  "message": "OK",
  "result": [
    {
      "blockNumber": "1743059",
      "timeStamp": "1466489498",
      "from": "0x2cac6e4b11d6b58f6d3c1c9d5fe8faa89f60e5a2",
      "to": "0x66a1c3eaf0f1ffc28d209c0763ed0ca614f3b002",
      "value": "7106740000000000",
      "contractAddress": "",
      "input": "",
      "type": "call",
      "gas": "2300",
      "gasUsed": "0",
      "isError": "0",
      "errCode": ""
    }
  ]
}
```
