# Get Contract ABI

openapi/api-reference/endpoint/getabi.json GET /v2/api
Retrieve the ABI for a verified smart contract.

No API key? The keyless Etherscan MCP server (`https://mcp-keyless.etherscan.io/mcp`, Streamable HTTP, no authentication, rate limited) serves this data as the `get_contract_abi` tool. It takes the same `chainid` parameter and returns the same result data. See [Etherscan MCP](/build-with-ai/mcp) for setup and limits.

```json Example response theme={null}
{
  "status": "1",
  "message": "OK",
  "result": "[{\"constant\":false,\"inputs\":[{\"name\":\"_c\",\"type\":\"string\"}],\"name\":\"enterValue\",\"outputs\":[],\"payable\":false,\"stateMutability\":\"nonpayable\",\"type\":\"function\"},{\"constant\":true,\"inputs\":[],\"name\":\"test\",\"outputs\":[{\"name\":\"\",\"type\":\"string\"}],\"payable\":false,\"stateMutability\":\"view\",\"type\":\"function\"}]"
}
```
