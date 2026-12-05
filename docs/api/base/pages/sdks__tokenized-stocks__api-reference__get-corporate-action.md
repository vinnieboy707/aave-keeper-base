# Get Corporate Action

Return a tokenized stock's announced or applied corporate action.

## Find the Action ID

Use the UUID at the end of the `uri` emitted in the token contract's onchain `Announcement` event. Do not use the event's `id` argument: it can be numeric or include a suffix such as `:pre` or `-1`. Announcements without an addressable URI cannot be looked up through this endpoint.

## Example

This example retrieves a GOOGLc cash dividend.

```bash cURL
curl https://api.coinbase.com/v1/tokenized-stocks/corporate-actions/e82812a6-0b24-41c4-8ed1-322d1b466d33
```

The response is the corporate action object itself, without a `corporate_action` wrapper. It includes the token, description, status, first announcement time, and onchain announcement history in chronological order.

- `CORPORATE_ACTION_STATUS_ANNOUNCED`: the action has been announced but its multiplier change has not taken effect. For a scheduled ERC-8056 update, it stays announced until its effective timestamp; it then becomes applied even though no event is emitted at that time.
- `CORPORATE_ACTION_STATUS_APPLIED`: the multiplier change has taken effect. For an instant update, `applied_at` is the announcement block time; for a scheduled update, it is the scheduled effective timestamp. Only then are `applied_at`, `multiplier_before`, and `multiplier_after` populated.

Multiplier values are already normalized from their 18-decimal fixed-point scale. Announcement `block_number` values are decimal strings in JSON.

A malformed UUID returns HTTP `400`; an unknown action or an action on a test/non-live token returns HTTP `404`. Temporarily unavailable or stale action data returns HTTP `503`. These errors use the JSON error format described in the [API overview](https://docs.base.org/sdks/tokenized-stocks/overview#errors).
