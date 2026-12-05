# List Cached Prospectuses

List cached approved prospectus documents by ticker, with ISINs when known.

## Example

```bash cURL
curl https://api.coinbase.com/v1/tokenized-stocks/prospectuses
```

The response contains a `prospectuses` array, sorted alphabetically by uppercase ticker. Each entry includes `ticker`, the underlying equity's `isin` when known, and a `documents` array. A ticker can have several documents, such as a primary prospectus and a later supplement.

Each document has these fields:

| Field | Description |
|---|---|
| `type` | `primary` or `supplementary` |
| `approval_date` | Approval date in `YYYY-MM-DD` format |
| `url` | Direct URL to the approved PDF |

Documents are ordered primary first, then newest approval date, then URL.

To get a single PDF for a ticker, use [Get Token Prospectus](https://docs.base.org/sdks/tokenized-stocks/api-reference/get-token-prospectus), which redirects to the first document in this order.

The prospectus cache refreshes in the background. Before a successful refresh, the cache can be empty and the `prospectuses` field can be omitted. This is a prospectus-availability list, not a list of tokens available for trading.
