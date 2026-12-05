# Get Contract Creator and Creation Tx Hash

openapi/api-reference/endpoint/getcontractcreation.json GET /v2/api
Retrieve a contract's deployer address and creation transaction.

No API key? The keyless Etherscan MCP server (`https://mcp-keyless.etherscan.io/mcp`, Streamable HTTP, no authentication, rate limited) serves this data as the `get_contract_creation` tool. It takes the same `chainid` parameter and returns the same result data. It omits the creation bytecode unless you pass `include_creation_bytecode: true`. See [Etherscan MCP](/build-with-ai/mcp) for setup and limits.

```json Example response theme={null}
{
  "status":"1",
  "message":"OK",
  "result":[
    {
      "contractAddress":"0xdac17f958d2ee523a2206206994597c13d831ec7",
      "contractCreator":"0x36928500bc1dcd7af6a2b4008875cc336b927d57",
      "txHash":"0x2f1c5c2b44f771e942a8506148e256f94f1a464babc938ae0690c6e34cd79190",
      "blockNumber":"4634748",
      "timestamp":"1511829681",
      "contractFactory":"",
      "creationBytecode":"0x606060405260008060146101000a81548160ff0219169083151502179055506000600355600060045534156200003457600080fd5b60405162002d7c38038062002d7c83398101604052808051906020019091908051820191906020018051820191906020018051906020019091905050336000806101000a81548173ffffffffffffffffffffffffffffffffffffffff021916908373ffffffffffffffffffffffffffffffffffffffff160217905550836001819055508260079080519060200190620000cf9291906200017a565b508160089080519060200190620000e89291906200017a565b508060098190555083600260008060009054906101000a900473ffffffffffffffffffffffffffffffffffffffff1673ffffffffffffffffffffffffffffffffffffffff1673ffffffffffffffffffffffffffffffffffffffff168152602001908152602001600020819055506000600a60146101000a81548160ff0219169083151502179055505050505062000229565b828054600181600116156101000203166002900490600052602060002090601f016020900481019282601f10620001bd57805160ff1916838001178555620001ee565b82800160010185558215620001ee579182015b82811115620001ed578251825591602001919060"
    }
  ]
}
```
