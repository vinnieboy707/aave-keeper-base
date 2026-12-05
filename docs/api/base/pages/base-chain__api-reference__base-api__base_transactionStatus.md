# base_transactionStatus

Checks whether a transaction is in the node mempool. Not available on the public Base endpoints.

Checks whether a specific transaction is present in the node's mempool. Use it to confirm that a node received a submitted transaction before the transaction appears in a block. When the node is configured to forward transactions to a sequencer, it forwards the status query there.

<Warning>
The public endpoints `https://mainnet.base.org` and `https://sepolia.base.org` reject this method with error `-32603` (`failed to fetch transaction status: Request rejected 403`). Call it on your own [Base node](https://docs.base.org/specifications/node-operators/run-a-node) or on an [RPC provider](https://docs.base.org/get-started/builder-stack) that exposes it.
</Warning>

<Note>
Requires [base/base](https://github.com/base/base) minimum client version v0.3.0.
</Note>

## Parameters

<ParamField body="transactionHash" type="string" required>
  The 32-byte transaction hash to query.
</ParamField>

## Returns

<ResponseField name="result" type="object">
  Transaction status object.

  <Expandable title="Status Fields">
    <ResponseField name="status" type="string">
      `"Known"` if the transaction is present in the mempool. `"Unknown"` if it has not been seen by this node.
    </ResponseField>
  </Expandable>
</ResponseField>

## Example

<CodeGroup>
```bash cURL
curl http://localhost:8545 \
  -X POST -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","method":"base_transactionStatus","params":["0xabc123..."],"id":1}'
```

```json Known
{"jsonrpc": "2.0", "id": 1, "result": {"status": "Known"}}
```

```json Unknown
{"jsonrpc": "2.0", "id": 1, "result": {"status": "Unknown"}}
```

```json Public endpoint
{"jsonrpc": "2.0", "id": 1, "error": {"code": -32603, "message": "failed to fetch transaction status: Request rejected `403`"}}
```
</CodeGroup>
