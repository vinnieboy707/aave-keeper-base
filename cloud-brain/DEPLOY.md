# Cloud Brain deploy — one safe step

This is the exact click order for Chenzo. Never put a secret value in a file,
a command or chat. The checks print names only.

## The two links

- Supabase SQL editor for project `cgahfflzotplqsanetbb`: https://supabase.com/dashboard/project/cgahfflzotplqsanetbb/sql/new
- Cloudflare dashboard: https://dash.cloudflare.com/

## Button order

1. Open the Supabase SQL editor link above.
   - Click **New query** if the editor shows a query list.
   - Copy the whole of `cloud-brain/schema/brain_memory.sql` into the editor.
   - Click **Run**.
   - Confirm the result says success. This creates `public.brain_memory` with row level security on and no policies.
2. Open the Cloudflare dashboard link above.
   - Click the profile icon at the top right -> **My Profile** -> **API Tokens** -> **Create Token**.
   - Choose the **Edit Cloudflare Workers** template -> **Continue to summary** -> **Create Token**.
   - Copy the token once and save it as the project secret `CLOUDFLARE_API_TOKEN`. Never paste it in chat.
   - After deploy, check **Workers & Pages** -> `honeycomb-cloud-brain` -> **Settings** -> **Variables and Secrets**. The Worker must show the secret names listed in step 3.
3. In the block recovery project, open **Settings** -> **Project settings** -> **Secrets** and save these names with real values:
   - `CLOUDFLARE_API_TOKEN` (from step 2)
   - `CLOUDFLARE_ACC_ID` (account id; required when the token covers more than one account)
   - `BRAIN_TOKEN` (a long random value; the Worker requires it)
   - `GEMINI_API_KEY`
   - `GITHUB_TOKEN`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - Watch source: `WATCH_SOURCE_URL` or `WATCH_ACCOUNTS` (one is required)
   - Provider and Cloudflare names, exact from Chenzo's document (first is `ONEINCH_API`): `ONEINCH_API`, `UNISWAP_API_KEY`, `NODECLOUD_STAT_API`, `NODECLOUD_KEYS_API`, `NODECORE_API`, `ARB_ONE_RPC`, `ARB_ONE_WSS`, `SOL_RPC`, `SOL_WSS`, `ETHERSCAN_API_KEY`, `CLOUDFLARE_ACCESS_KEY_ID`, `CLOUDFLARE_SECRET_ACCESS_KEY`, `CLOUDFLARE_S3_API_ENDPOINT`, `RELAY_KEEPER_TOKEN`, `RENDER_API_KEY`, `SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `SUPABASE_SERVICE_KEY`, `SUPABASE_KEY`, `SUPABASE_KEEPER_SCHEMA`
   - Optional: `OPENROUTER_API_KEY`, `COINMARKETCAP_API_KEY`, `CRYPTOCOMPARE_API_KEY`, `ETH_RPC_URL` (the first three are live-tested working 2026-12-23 2:23 PM PT and upload when present; the required gate is unchanged)
   The deploy check reads all five required names and the watch source from this project environment. The deploy uploads them and any present optional Worker secrets to the Worker over stdin.
4. From a clean `main` clone, run the read-only preflight first:

```bash
npm run brain:preflight
```

`npm run brain:preflight` checks that Supabase table `public.brain_memory` exists and lists every missing secret name. It makes one read-only GET, writes nothing and prints names only, never values. Fix every `MISSING` line, then run the deploy.

Preflight and guard proofs are in [VERIFY.md](VERIFY.md) (m166 shield fixes and the earlier m164 preflight record). The audit records are [docs/audit/cloud-brain-guards-2026-12-19.md](../docs/audit/cloud-brain-guards-2026-12-19.md), [docs/audit/cloud-brain-guards-recheck-2026-12-19.md](../docs/audit/cloud-brain-guards-recheck-2026-12-19.md) (m162 re-check and m166 fix record) and [docs/audit/m161-phone-steps-and-cloud-brain-verify-2026-12-19.md](../docs/audit/m161-phone-steps-and-cloud-brain-verify-2026-12-19.md) (m161 deploy-check verification).

5. Run the one deploy command:

```bash
npm run brain:deploy
```

`npm run brain:deploy` first runs `cloud-brain/scripts/deploy-check.ts`. If any required name or the watch source is unset, it prints `REFUSED: <NAME> is not set.` for each missing name, exits 1, makes no network call and prints no value. It also checks the offline shape of `CLOUDFLARE_API_TOKEN` with guard `cloudflare-api-token-shape`: 40 alphanumeric characters, or `cfut_` or `cfat_` followed by 40 alphanumeric characters and 8 hex characters. A malformed token prints `REFUSED: CLOUDFLARE_API_TOKEN fails guard cloudflare-api-token-shape`, exits 1 before any network call and is never printed. If all names are set and the token shape passes, it uploads the secrets, deploys the Worker, verifies the secret names on the Worker and checks `https://honeycomb-cloud-brain.chronos707.workers.dev/api/status`.
6. Open `https://honeycomb-cloud-brain.chronos707.workers.dev/api/status` and confirm HTTP 200. A failed read is not zero accounts: check the watch field for `FAILED` and the error text. The `cron` field must show `lastRun`, `heartbeatCheck` and `relayCheck`.
7. Read back the KV heartbeat path: `GET https://honeycomb-cloud-brain.chronos707.workers.dev/api/heartbeat`. It uses the `KEEPER_KV` binding (namespace `2974d33f0a2046e7b26d4fc2d3991939`). Before the first `POST /_heartbeat`, it reports `present: false` and no error; a broken read is a loud 502. Record the read time in America/Los_Angeles. The build record is [docs/audit/cloudflare-build-first-3-2026-12-20.md](../docs/audit/cloudflare-build-first-3-2026-12-20.md).
