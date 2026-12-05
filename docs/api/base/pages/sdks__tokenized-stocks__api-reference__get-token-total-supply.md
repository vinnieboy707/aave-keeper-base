# Get Token Total Supply

Return a tokenized stock's ERC-20 total supply, normalized by the token's decimals.

## Example

This example uses AMDc. For other tokens, use an address returned by [List Tokenized Stocks](https://docs.base.org/sdks/tokenized-stocks/api-reference/list-tokenized-stocks).

```bash cURL
curl https://api.coinbase.com/v1/tokenized-stocks/total-supply/0xB2000000000000000000000d8Ce462E99ee7A47B
```

The response is a JSON number, not an object with a `total_supply` property. It is normalized by the token's decimals, so do not divide it again.

A malformed contract address returns HTTP `400` with service code `3`. A correctly formatted address that is not a supported tokenized equity token returns HTTP `404` with service code `5`.
