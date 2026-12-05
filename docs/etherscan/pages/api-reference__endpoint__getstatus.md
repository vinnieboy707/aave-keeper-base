# Check Contract Execution Status

openapi/api-reference/endpoint/getstatus.json GET /v2/api
Retrieves the current status and execution result of a specific transaction.

No API key? The keyless Etherscan MCP server (`https://mcp-keyless.etherscan.io/mcp`, Streamable HTTP, no authentication, rate limited) serves this data as the `get_transaction_status` tool. It takes the same `chainid` parameter and returns the same result data. See [Etherscan MCP](/build-with-ai/mcp) for setup and limits.

```json Example response theme={null}
{
  "status": "1",
  "message": "OK",
  "result": {
    "isError": "1",
    "errDescription": "Bad jump destination"
  }
}
```
