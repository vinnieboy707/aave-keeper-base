# Get Token Prospectus

Redirect to a tokenized stock's approved prospectus PDF.

## Example

Use the token ticker, including its token suffix. Tickers are case-insensitive; the `.pdf` suffix is optional. Dotted share-class tickers such as `BRK.Bc` are supported.

```bash cURL
curl -L https://api.coinbase.com/v1/tokenized-stocks/prospectus/TSLAc.pdf --output TSLAc.pdf
```

The endpoint returns HTTP `302` with the approved prospectus PDF URL in the `Location` header. When a ticker has several documents, it redirects to the first one in the order that [List Cached Prospectuses](https://docs.base.org/sdks/tokenized-stocks/api-reference/list-cached-prospectuses) returns: primary first, then newest approval date, then URL. The `-L` flag follows the redirect to download the PDF. This endpoint does not return JSON.

A malformed ticker returns HTTP `400`. A ticker with no available prospectus returns HTTP `404`. These errors have plain-text bodies. Use [List Cached Prospectuses](https://docs.base.org/sdks/tokenized-stocks/api-reference/list-cached-prospectuses) to discover available tickers.
