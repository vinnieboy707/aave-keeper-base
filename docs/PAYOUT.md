# Payout route: how money reaches Chenzo

Primary marketplace: **API.market**. Source pages were read on 2026-12-30 between 00:16 and 00:19 PST.

## The money path, step by step

1. **Buyer subscribes to the Pro plan on API.market.** The buyer pays $29 a month through API.market. API.market handles sign-up, keys, billing, invoices and payments (https://docs.api.market/seller-docs/api-seller-console.md). API.market charges the buyer and holds the money.
2. **API.market keeps its platform fee.** Up to 20%, so the seller keeps 80%. For a $29 sale that is $23.20 to Chenzo before any payout fee (https://api.market/seller, read 2026-12-30 00:19 PST). The fee is renegotiable after $2,500 in monthly recurring revenue (same page).
3. **Chenzo saves payout details in the Seller Console.** Go to **Sales -> Payout Settings** (also reachable from the **Add payout details** step on the setup checklist). Fill in Full Name, Phone Number, Full Address, Account Type (Personal or Business), Tax ID if any, and Purpose code if needed for an international bank transfer. Then pick the payout method (https://docs.api.market/seller-docs/adding-payout-details.md, read 2026-12-30 00:18 PST):
   - **Bank Transfer**: enter account number, routing number and SWIFT/BIC. Money is sent by wire to that bank account.
   - **PayPal**: enter the email linked to the PayPal account. Money is sent to that PayPal email.
   - Use the same name that is on the bank or PayPal account to avoid payout delays.
   - Click **Save Payout Details**.
4. **API.market pays out monthly.** Payouts are processed monthly, 30 days after the earning period ends. The minimum payout is $50 USD. A balance under $50 rolls over to the next month until it reaches $50 (https://docs.api.market/seller-docs/adding-payout-details.md, read 2026-12-30 00:18 PST).
5. **The payout lands in Chenzo's bank account or PayPal.** API.market says payouts are paid automatically and every payout can be tracked from the seller dashboard (https://api.market/seller, read 2026-12-30 00:19 PST).
6. **Check the payout record.** The Seller Console Overview shows Total revenue and API calls; Analytics & Logs shows usage (https://docs.api.market/seller-docs/api-seller-console.md). The payout page states no payout fee for bank transfer or PayPal. The Terms say provider fee structures and payment schedules are in a separate agreement or the provider dashboard (https://api.market/terms_of_service, read 2026-12-30 00:19 PST). Confirm the first payout statement in the dashboard before relying on a net figure.

## What Chenzo must do himself

Only Chenzo can do these steps. They need his login, his bank or PayPal details, and his tax details. Nothing here was done by the agent.

- Create the API.market Seller Console account and organization (https://api.market/seller, button "List your API").
- Open **Sales -> Payout Settings** and save bank transfer or PayPal details. This is personal and financial data, so it is typed only by him on his device.
- Add store details under **Settings -> Store Settings** (store name max 16 characters, slug max 16 characters) (https://docs.api.market/seller-docs/adding-store-details.md).

## If RapidAPI is ever used instead (secondary)

- RapidAPI takes a flat 25% marketplace fee and pays only by PayPal, reduced by the PayPal processing fee. For a $29 sale that is $21.75 before the PayPal fee (https://docs.rapidapi.com/docs/payouts-and-finance.md, read 2026-12-30 00:21 PST).
- Add PayPal under **avatar -> Personal Payouts -> Link PayPal** (same page).
- Charges for a month are consolidated and paid at the end of the following month (same page).
- This path is not set up. It is listed only so the choice is clear.

## Costs on Chenzo's side

Zero. The Worker runs on the Cloudflare Workers Free plan and D1 Free tier. The Worker refuses calls past 100,000 metered calls a day, so it cannot spill into paid usage. API.market is free to list (https://api.market/seller, read 2026-12-30 00:19 PST).
