# eth_getBlockTransactionCountByNumber

Returns the number of transactions in a block by block number.

Returns the number of transactions in a block matching the given block number.

<Note>
Since [Denim](https://docs.base.org/upgrades/denim/overview), Base produces a canonical block every 200ms and Flashblocks are retired. The `"pending"` tag is still accepted, but it no longer returns Flashblocks preconfirmation state. Use `"latest"` for the newest canonical block. See [Migrate From Flashblocks](https://docs.base.org/upgrades/denim/migrate-from-flashblocks).
</Note>

## Parameters

<ParamField body="block" type="string" required>
  Block number in hex, or `"latest"`, `"pending"`, `"safe"`, `"finalized"`, `"earliest"`.
</ParamField>

## Returns

<ResponseField name="result" type="string">
  The number of transactions in the block as a hexadecimal integer.
</ResponseField>

## Example

<CodeGroup>
```json Request
{
  "jsonrpc": "2.0",
  "method": "eth_getBlockTransactionCountByNumber",
  "params": ["latest"],
  "id": 1
}
```

```json Response
{
  "jsonrpc": "2.0",
  "id": 1,
  "result": "0x1f"
}
```
</CodeGroup>
