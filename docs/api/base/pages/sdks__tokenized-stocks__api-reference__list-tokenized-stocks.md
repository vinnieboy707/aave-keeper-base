# List Tokenized Stocks

Return the Coinbase-issued tokenized-stock records currently exposed through the API.

## Example

```bash cURL
curl https://api.coinbase.com/v1/tokenized-stocks
```

## Pagination

The default page size is `100` when `page_size` is omitted or `0`. Values above `500` are capped at `500`. Negative page sizes, malformed page sizes or cursors, and invalid `include_zero_supply` values return HTTP `400`.

Pass the response's `next_page_token` as `page_token` to retrieve the next page, keeping `page_size` and `include_zero_supply` unchanged. Continue until `next_page_token` is omitted. Live tokens with zero supply (never minted or fully burned) are included by default over HTTP; set `include_zero_supply=false` to exclude them. Test and not-live tokens are never returned. Positive-supply tokens are ordered by contract address first, followed by zero-supply tokens ordered by contract address.

## Response Fields

The token schema includes `description` and `first_mint_date`. The first-mint date is the UTC block timestamp of the token's first positive mint, not its deployment time. It can be absent if never minted or not yet resolved.

Default-valued scalar fields, empty arrays, and unset timestamps can be omitted. For example, a zero `total_supply` field can be omitted even when its token remains in the list by default. Check the [response field guidance](https://docs.base.org/sdks/tokenized-stocks/overview#interpreting-response-fields) before interpreting missing supply or NAV data.
