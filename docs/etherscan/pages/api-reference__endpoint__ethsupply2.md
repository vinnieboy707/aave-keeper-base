# Get Total Supply of Ether 2

openapi/api-reference/endpoint/ethsupply2.json GET /v2/api
Retrieves the current Ether supply, including circulation, ETH2 staking rewards, EIP-1559 burned fees, and total ETH withdrawn from the beacon chain.

```json Example response theme={null}
{
  "status": "1",
  "message": "OK",
  "result": {
    "EthSupply": "122373866217800000000000000",
    "Eth2Staking": "2940327167090033000000000",
    "BurntFees": "4610942856337430575173814",
    "WithdrawnTotal": "7618584348954597000000000"
  }
}
```
