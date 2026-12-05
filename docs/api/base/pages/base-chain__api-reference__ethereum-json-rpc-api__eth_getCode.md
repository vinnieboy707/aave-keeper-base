# eth_getCode

Returns the contract bytecode at an address.

Returns the compiled bytecode at a given address. Returns `"0x"` for externally owned accounts (EOAs).

<Note>
Since [Denim](https://docs.base.org/upgrades/denim/overview), Base produces a canonical block every 200ms and Flashblocks are retired. The `"pending"` tag is still accepted, but it no longer returns Flashblocks preconfirmation state. Use `"latest"` for the newest canonical state. See [Migrate From Flashblocks](https://docs.base.org/upgrades/denim/migrate-from-flashblocks).
</Note>

## Parameters

<ParamField body="address" type="string" required>
  The 20-byte address to query.
</ParamField>

<ParamField body="block" type="string" required>
  Block number in hex, or `"latest"`, `"pending"`, `"safe"`, `"finalized"`, `"earliest"`.
</ParamField>

## Returns

<ResponseField name="result" type="string">
  The bytecode at the address as a hex string. `"0x"` if there is no code.
</ResponseField>

## Example

<CodeGroup>
```bash Standard (latest) lines wrap expandable
curl https://mainnet.base.org \
  -X POST \
  -H "Content-Type: application/json" \
  -d '{
    "jsonrpc": "2.0",
    "method": "eth_getCode",
    "params": ["0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", "latest"],
    "id": 1
  }'
```

```json Response
{
  "jsonrpc": "2.0",
  "id": 1,
  "result": "0x608060405234801561001057600080fd5b50..."
}
```
</CodeGroup>
