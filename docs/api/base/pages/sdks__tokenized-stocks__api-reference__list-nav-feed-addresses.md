# List NAV Feed Addresses

List configured Chainlink NAV price feeds for tokenized stocks on Base.

## Example

```bash cURL
curl https://api.coinbase.com/v1/tokenized-stocks/nav-feeds
```

## Response Fields

The response contains a `nav_feeds` array, ordered by token contract address. Each entry contains `contract_address` (the token contract address) and `nav_feed_address` (its Chainlink NAV price feed address); both are EIP-55 checksummed. The endpoint returns one entry per token with a configured NAV feed. Tokens without a configured feed can have `nav_price` set to zero and `nav_price_updated_at` omitted in [List Tokenized Stocks](https://docs.base.org/sdks/tokenized-stocks/api-reference/list-tokenized-stocks).
