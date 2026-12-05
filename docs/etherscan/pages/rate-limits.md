# Rate Limits

Rate limits and PRO-endpoint availability for each Etherscan API plan tier.

| API Tier | Rate Limit | PRO Endpoints |
| - | - | - |
| Free | 3 calls/second, up to 100,000 calls/day, [selected chains](/supported-chains) only | Not Available |
| Lite | 5 calls/second, up to 100,000 calls/day | Not Available |
| Standard | 10 calls/second, up to 200,000 calls/day | Available |
| Advanced | 20 calls/second, up to 500,000 calls/day | Available |
| Professional | 30 calls/second, up to 1,000,000 calls/day | Available |
| Pro Plus | 30 calls/second, up to 1,500,000 calls/day | Available |
| Dedicated/Custom | [**Contact Us**](https://etherscan.io/contactus?id=11) | Available |

> [card] [View API plans and pricing](https://etherscan.io/api/pricing)
>
> Compare tiers and upgrade for higher rate limits and PRO endpoints.

## Usage and overage

Every plan includes a daily call limit (see the table above) alongside its per-second rate limit. Effective **November 3, 2026**, requests are blocked once you reach your plan's daily limit, unless overage is turned on.

### Paid plans

[Paid plans](https://etherscan.io/api/pricing) (Lite tier and above) can turn on overage to keep requests running past the daily limit. It is off by default. To turn it on:

1. Go to your [API dashboard](https://etherscan.io/apidashboard).
2. Under **Usage Limit Preferences**, turn on **Allow Overage Charges**.
3. Set a monthly spend cap.

When overage is on:

* Overage is billed monthly at $0.00003 per call ($3 per 100,000 calls), based on your current billing cycle.
* Once your monthly spend cap is reached, overage requests are blocked until the next billing cycle begins or you increase the cap. Your daily limit continues to reset as usual.
* Your per-second rate limit still applies.

When overage is off, requests are blocked once you reach your daily limit, until it resets. To raise the daily limit instead, upgrade your [plan](https://etherscan.io/api/pricing).

### Free tier

Free tier usage is capped at the daily limit, with no overage. Once you reach it, requests are blocked until the limit resets. To go past the cap, upgrade to a [paid plan](https://etherscan.io/api/pricing).
