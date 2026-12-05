# Get Block Number by Timestamp

openapi/api-reference/endpoint/getblocknobytime.json GET /v2/api
Retrieves the block number mined at a specific timestamp.

No API key? The keyless Etherscan MCP server (`https://mcp-keyless.etherscan.io/mcp`, Streamable HTTP, no authentication, rate limited) serves this data as the `get_block_by_timestamp` tool. It takes the same `chainid` parameter and returns the same result data. See [Etherscan MCP](/build-with-ai/mcp) for setup and limits.

```json Example response theme={null}
{
  "status": "1",
  "message": "OK",
  "result": "9251482"
}
```
