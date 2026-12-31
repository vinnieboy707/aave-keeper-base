<!-- living-doc: doc=env-secrets edition=c4953c122658 commit=78bf7e67 date=2026-12-31 -->
# Environment secrets — names only and the store that holds each

Purpose: List every secret-like environment variable name and the store that holds it, with no secret values.

Edition: commit 78bf7e67 | date 2026-12-31 | edition c4953c122658

This page lists secret names only. It never contains a secret value, and the generator never reads `.env`.

## Secret stores

**What this means:** This section records facts read from this build so a reader can check them without opening code.

| Store | What it holds | Source |
| --- | --- | --- |
| Local user secrets file | `$XDG_CONFIG_HOME/aave-keeper/secrets.env` (default `~/.config/aave-keeper/secrets.env`), mode 600 | `src/secrets.ts` |
| Local project .env | `<repo>/.env`, never committed | `src/secrets.ts` |
| Defaults | `.env.example` (documented names and non-secret defaults) | `src/secrets.ts` |
| systemd EnvironmentFile | `/etc/keeper/keeper.env` for keeper, dashboard and headstart units | `deploy/systemd/keeper*.service` |
| Cloudflare Worker secret/binding (honeycomb-cloud-brain) | required and optional Worker secrets | `cloud-brain/src/deploy-check.ts`, `cloud-brain/wrangler.toml` |
| Cloudflare Worker binding/secret (honeycomb-relay) | relay token and ntfy topic/bindings | `deploy/relay/*.js` |
| GitHub Actions secret | deploy and self-heal workflows | `.github/workflows/deploy.yml`, `.github/workflows/self-heal.yml` |

Precedence: real environment > user secrets file > project `.env` > `.env.example` defaults. A missing required name stops boot with its name.

## Secret names (46)

**What this means:** This section records facts read from this build so a reader can check them without opening code.

| Name | Required | Store(s) holding it |
| --- | --- | --- |
| `ACROSS_API_KEY` | optional | local secrets.env (~/.config/aave-keeper/secrets.env, mode 600) or project .env (not committed) |
| `AI_API_KEY` | optional | local secrets.env (~/.config/aave-keeper/secrets.env, mode 600) or project .env (not committed) |
| `ALCHEMY_API_KEY` | optional | no store named in repo scan (see data/env-canon.json and docs/KEYS.md) |
| `ALERT_NTFY_TOKEN` | optional | local secrets.env (~/.config/aave-keeper/secrets.env, mode 600) or project .env (not committed) |
| `BRAIN_TOKEN` | optional | Cloudflare Worker secret/binding (honeycomb-cloud-brain); local secrets.env (~/.config/aave-keeper/secrets.env, mode 600) or project .env (not committed) |
| `CLOUDFLARE_ACCESS_KEY_ID` | optional | local secrets.env (~/.config/aave-keeper/secrets.env, mode 600) or project .env (not committed) |
| `CLOUDFLARE_API_TOKEN` | optional | local secrets.env (~/.config/aave-keeper/secrets.env, mode 600) or project .env (not committed) |
| `CLOUDFLARE_SECRET_ACCESS_KEY` | optional | local secrets.env (~/.config/aave-keeper/secrets.env, mode 600) or project .env (not committed) |
| `COINMARKETCAP_API_KEY` | optional | Cloudflare Worker secret/binding (honeycomb-cloud-brain); local secrets.env (~/.config/aave-keeper/secrets.env, mode 600) or project .env (not committed) |
| `CRYPTOCOMPARE_API_KEY` | optional | Cloudflare Worker secret/binding (honeycomb-cloud-brain); local secrets.env (~/.config/aave-keeper/secrets.env, mode 600) or project .env (not committed) |
| `DASH_TOKEN` | optional | local secrets.env (~/.config/aave-keeper/secrets.env, mode 600) or project .env (not committed) |
| `DEPLOY_KEY` | optional | GitHub Actions secret; local secrets.env (~/.config/aave-keeper/secrets.env, mode 600) or project .env (not committed) |
| `DEPLOY_KEYSTORE_FILE` | optional | local secrets.env (~/.config/aave-keeper/secrets.env, mode 600) or project .env (not committed) |
| `DEPLOY_KEYSTORE_PASSWORD` | optional | local secrets.env (~/.config/aave-keeper/secrets.env, mode 600) or project .env (not committed) |
| `DEPLOY_KEYSTORE_PASSWORD_FILE` | optional | local secrets.env (~/.config/aave-keeper/secrets.env, mode 600) or project .env (not committed) |
| `ETHERSCAN_API_KEY` | optional | Cloudflare Worker secret/binding (honeycomb-cloud-brain); local secrets.env (~/.config/aave-keeper/secrets.env, mode 600) or project .env (not committed) |
| `EXECUTOR_WEBHOOK_TOKEN` | optional | no store named in repo scan (see data/env-canon.json and docs/KEYS.md) |
| `GEMINI_API_KEY` | optional | Cloudflare Worker secret/binding (honeycomb-cloud-brain); GitHub Actions secret; local secrets.env (~/.config/aave-keeper/secrets.env, mode 600) or project .env (not committed) |
| `GITHUB_TOKEN` | optional | Cloudflare Worker secret/binding (honeycomb-cloud-brain) |
| `GROQ_API_KEY` | optional | local secrets.env (~/.config/aave-keeper/secrets.env, mode 600) or project .env (not committed) |
| `HUB_DEVICE_KEY_FILE` | optional | local secrets.env (~/.config/aave-keeper/secrets.env, mode 600) or project .env (not committed) |
| `KEEPER_WEBHOOK_TOKEN` | optional | local secrets.env (~/.config/aave-keeper/secrets.env, mode 600) or project .env (not committed) |
| `KEYSTORE_FILE` | optional | local secrets.env (~/.config/aave-keeper/secrets.env, mode 600) or project .env (not committed) |
| `KEYSTORE_PASSWORD` | optional | local secrets.env (~/.config/aave-keeper/secrets.env, mode 600) or project .env (not committed) |
| `KEYSTORE_PASSWORD_FILE` | optional | local secrets.env (~/.config/aave-keeper/secrets.env, mode 600) or project .env (not committed) |
| `NODECLOUD_KEYS_API` | optional | Cloudflare Worker secret/binding (honeycomb-cloud-brain); local secrets.env (~/.config/aave-keeper/secrets.env, mode 600) or project .env (not committed) |
| `OPENROUTER_API_KEY` | optional | Cloudflare Worker secret/binding (honeycomb-cloud-brain); GitHub Actions secret; local secrets.env (~/.config/aave-keeper/secrets.env, mode 600) or project .env (not committed) |
| `OPERATOR_PRIVATE_KEY` | optional | no store named in repo scan (see data/env-canon.json and docs/KEYS.md) |
| `OWNER_KEY` | optional | no store named in repo scan (see data/env-canon.json and docs/KEYS.md) |
| `OWNER_KEYSTORE_FILE` | optional | no store named in repo scan (see data/env-canon.json and docs/KEYS.md) |
| `OWNER_KEYSTORE_PASSWORD` | optional | no store named in repo scan (see data/env-canon.json and docs/KEYS.md) |
| `OWNER_KEYSTORE_PASSWORD_FILE` | optional | no store named in repo scan (see data/env-canon.json and docs/KEYS.md) |
| `OWNER_PRIVATE_KEY` | optional | no store named in repo scan (see data/env-canon.json and docs/KEYS.md) |
| `PRIVATE_KEY` | optional | local secrets.env (~/.config/aave-keeper/secrets.env, mode 600) or project .env (not committed) |
| `RELAY_KEEPER_TOKEN` | optional | Cloudflare Worker binding/secret (honeycomb-relay); local secrets.env (~/.config/aave-keeper/secrets.env, mode 600) or project .env (not committed) |
| `RENDER_API_KEY` | optional | Cloudflare Worker secret/binding (honeycomb-cloud-brain); local secrets.env (~/.config/aave-keeper/secrets.env, mode 600) or project .env (not committed) |
| `RESET_KEYS` | optional | no store named in repo scan (see data/env-canon.json and docs/KEYS.md) |
| `SERVICE_ROLE_KEY` | optional | no store named in repo scan (see data/env-canon.json and docs/KEYS.md) |
| `SUPABASE_ACCESS_TOKEN` | optional | no store named in repo scan (see data/env-canon.json and docs/KEYS.md) |
| `SUPABASE_KEY` | optional | local secrets.env (~/.config/aave-keeper/secrets.env, mode 600) or project .env (not committed) |
| `SUPABASE_SECRET_KEY` | optional | local secrets.env (~/.config/aave-keeper/secrets.env, mode 600) or project .env (not committed) |
| `SUPABASE_SERVICE_KEY` | optional | GitHub Actions secret; local secrets.env (~/.config/aave-keeper/secrets.env, mode 600) or project .env (not committed) |
| `SUPABASE_SERVICE_ROLE_KEY` | optional | Cloudflare Worker secret/binding (honeycomb-cloud-brain); local secrets.env (~/.config/aave-keeper/secrets.env, mode 600) or project .env (not committed) |
| `TELEGRAM_BOT_TOKEN` | optional | local secrets.env (~/.config/aave-keeper/secrets.env, mode 600) or project .env (not committed) |
| `UNISWAP_API_KEY` | optional | Cloudflare Worker secret/binding (honeycomb-cloud-brain); local secrets.env (~/.config/aave-keeper/secrets.env, mode 600) or project .env (not committed) |
| `ZEROEX_API_KEY` | optional | local secrets.env (~/.config/aave-keeper/secrets.env, mode 600) or project .env (not committed) |

Rule: keys live only in the named store. Never commit a value, print one, or paste one into a command, log or chat.
