# Changelog

Recent updates and changes to the Etherscan API.

**December 2026**

## Agent help in API key errors

**Updated:** December 2, 2026.

API key error responses now include an `agent_help` object with a short explanation and links for AI agents. The existing `status`, `message` and `result` fields are unchanged, as is the HTTP status code. The new field is added to these errors:

* Missing API key (`API_KEY_MISSING`)
* Invalid API key (`API_KEY_INVALID`)
* Too many invalid API key attempts (`INVALID_KEY_IP_THROTTLED`)

Example response for an invalid API key:

```json theme={null}
{
  "status": "0",
  "message": "NOTOK",
  "result": "Invalid API Key (#err2)",
  "agent_help": {
    "code": "API_KEY_INVALID",
    "message": "The API key provided is not valid. Check or get your key at https://docs.etherscan.io/set-up-your-api-key.md. AI agents using MCP can connect without a key: https://mcp-keyless.etherscan.io/mcp (rate limited, no PRO tools).",
    "get_key": "https://docs.etherscan.io/set-up-your-api-key.md",
    "keyless_mcp": "https://mcp-keyless.etherscan.io/mcp",
    "docs": "https://docs.etherscan.io/build-with-ai/mcp.md"
  }
}
```

**November 2026**

## Abstract Mainnet deprecation

**Updated:** November 11, 2026.

**Effective date:** November 30, 2026.

API support for Abstract Mainnet (chainid: 2741) will be deprecated. After the effective date, API requests to this chain will no longer be supported.

***

## Avalanche Fuji and Abstract Sepolia Testnet deprecation

**Updated:** November 3, 2026.

**Effective date:** November 15, 2026.

API support for the following chains will be deprecated:

* Avalanche Fuji Testnet (chainid: 43113)
* Abstract Sepolia Testnet (chainid: 11124)

After the effective date, API requests to these chains will no longer be supported. For Abstract Sepolia Testnet, this replaces the earlier effective date of October 31, 2026.

***

## HyperEVM API moving to paid plans

**Updated:** November 2, 2026.

**Effective date:** December 1, 2026.

HyperEVM Mainnet (chainid: 999) community endpoints remain free until **November 30, 2026**. Effective **December 1, 2026**, they require a [Lite plan or above](https://etherscan.io/api/pricing). Source code and ABI endpoints remain free on all plans, including the Free tier.

**October 2026**

## API overage for paid plans

**Updated:** October 27, 2026.

**Effective date:** November 3, 2026.

Requests are blocked once you reach your plan's daily limit, unless overage is turned on. Paid plans (Lite tier and above) can turn on overage to keep requests running past the limit.

* **Off by default:** turn on **Allow Overage Charges** under **Usage Limit Preferences** in your [API dashboard](https://etherscan.io/apidashboard), then set a monthly spend cap.
* **Pricing:** $0.00003 per call ($3 per 100,000 calls), billed monthly.
* **Free tier:** stays capped at the daily limit, with no overage.

See [Usage and overage](/rate-limits#usage-and-overage) for details.

***

## Archived chain data

**Updated:** October 21, 2026.

Historical address transaction data for Blast Mainnet (chainid: 81457) will remain available on request after API support ends on October 31, 2026. See [Archived chains](/archived-chains) for how to request access.

***

## Etherscan in ChatGPT and Claude

**Updated:** October 15, 2026.

Etherscan is available in ChatGPT and Claude, with no API key or Etherscan account. Add it from each app's directory and ask about wallets, transactions, and contracts in plain language. Both use the keyless [Etherscan MCP](/build-with-ai/mcp) server and are read-only.

* **ChatGPT plugin:** available since **September 24, 2026**. See [ChatGPT Plugin](/build-with-ai/chatgpt-plugin).
* **Claude connector:** available since **October 8, 2026**. See [Claude Connector](/build-with-ai/claude-connector).

***

## ApeChain & Blast deprecation

**Updated:** October 14, 2026.

**Effective date:** October 31, 2026.

API support for the following chains will be deprecated:

* ApeChain Mainnet (chainid: 33139)
* ApeChain Curtis Testnet (chainid: 33111)
* Blast Mainnet (chainid: 81457)
* Blast Sepolia Testnet (chainid: 168587773)

After the effective date, API requests to these chains will no longer be supported.

***

## Minimal proxy indicator in Get Contract Source Code

**Updated:** October 7, 2026.

Effective **September 2, 2026**, the `Proxy` field in [Get Contract Source Code](/api-reference/endpoint/getsourcecode) responses returns `2` for minimal proxy contracts, alongside `0` (not a proxy) and `1` (proxy). For minimal proxies, `Implementation` returns the target contract and `ConstructorArguments` is empty.

If your integration checks for `Proxy` equal to `1`, update it to handle `2` as well.

***

## opBNB Mainnet & Testnet deprecation

**Updated:** October 1, 2026.

**Effective date:** October 12, 2026.

API support for the following chains will be deprecated:

* opBNB Mainnet (chainid: 204)
* opBNB Testnet (chainid: 5611)

After the effective date, API requests to these chains will no longer be supported.

***

## Community Free API Limit for Arbitrum

**Updated:** October 1, 2026.

**Effective date:** November 1, 2026.

**Applicable chains:** Arbitrum One Mainnet (42161) and Arbitrum Sepolia Testnet (421614).

Effective **November 1, 2026**, we are updating how Free tier API access is allocated on the chains listed above. Each chain will have its own shared pool of free API calls available to all Free tier users collectively, rather than a separate allocation per API key.

Once a chain’s shared pool is depleted, Free tier requests on that chain will be temporarily unavailable until the pool resets. The reset time is indicated in the [error response](/common-error-messages#community-free-api-limit) returned with each affected request. For higher, uninterrupted throughput, we recommend upgrading to [API Pro](https://etherscan.io/api/pricing).

***

## Community Free API Limit for Linea

**Updated:** October 1, 2026.

**Applicable chains:** Linea Mainnet (59144) and Linea Sepolia Testnet (59141).

Effective **August 4, 2026**, Free tier API access on the chains listed above is allocated differently. Each chain has its own shared pool of free API calls available to all Free tier users collectively, rather than a separate allocation per API key.

Once a chain’s shared pool is depleted, Free tier requests on that chain will be temporarily unavailable until the pool resets. The reset time is indicated in the [error response](/common-error-messages#community-free-api-limit) returned with each affected request. For higher, uninterrupted throughput, we recommend upgrading to [API Pro](https://etherscan.io/api/pricing).

**September 2026**

## New endpoint: ENS forward resolution

**Updated:** September 28, 2026.

The new [Resolve an ENS Name to an Address](/api-reference/endpoint/forwardresolve) endpoint resolves an ENS name or onchain subdomain to its address on Ethereum mainnet.

Available on Free and paid plans, with Free tier requests throttled to **1 call/second**.

***

## Arc Mainnet support

**Updated:** September 16, 2026.

Arc Mainnet is now supported by the Etherscan API. Set `chainid=5042` to query data for the chain, alongside every other [supported chain](/supported-chains).

Community endpoints are free until **October 15, 2026**. Effective **October 16, 2026**, they require a [Lite plan or above](https://etherscan.io/api/pricing). Source code and ABI endpoints remain free on all plans, including the Free tier.

***

## Robinhood Chain Mainnet support

**Updated:** September 16, 2026.

Robinhood Chain Mainnet is now supported by the Etherscan API. Set `chainid=4663` to query data for the chain, alongside every other [supported chain](/supported-chains).

Community endpoints are free until **October 15, 2026**. Effective **October 16, 2026**, they require a [Lite plan or above](https://etherscan.io/api/pricing). Source code and ABI endpoints remain free on all plans, including the Free tier.

***

## Community Free API Limit for Katana

**Updated:** September 7, 2026.

**Applicable chains:** Katana Mainnet (747474) and Katana Bokuto (737373).

We are updating how Free tier API access is allocated on the chains listed above. Each chain now has its own shared pool of free API calls available to all Free tier users collectively, rather than a separate allocation per API key.

Once a chain’s shared pool is depleted, Free tier requests on that chain will be temporarily unavailable until the pool resets. The reset time is indicated in the [error response](/common-error-messages#community-free-api-limit) returned with each affected request. For higher, uninterrupted throughput, we recommend upgrading to [API Pro](https://etherscan.io/apis).

**July 2026**

## Gnosis API moving to paid plans

**Updated:** July 24, 2026

**Effective date:** September 1, 2026

The Gnosisscan block explorer (gnosisscan.io) will be discontinued on **August 11, 2026 (23:59 UTC)**. See [Discontinuation of a Block Explorer](https://info.etherscan.com/discontinuation-of-a-block-explorer/) for details.

To ease the transition, Gnosis (Chain ID 100) community endpoints will remain free for all users until **August 31, 2026**. Effective **September 1, 2026**, API access will change as follows:

* Community endpoints will require a **Lite plan or above**.
* Pro endpoints will continue to require a **Standard plan or above**, as they do today.

Source code and ABI endpoints are **not affected by this change** and will continue to be free on all plans, including the Free tier.

**What you need to do:** If your integration uses endpoints on Gnosis, check your plan tier and upgrade if needed, or update your integration.

***

## Community Free API Limit

**Updated:** July 16, 2026

**Applicable chains:** Celo Mainnet (42220) and Celo Sepolia Testnet (11142220)

We are updating how Free tier API access is allocated on the chains listed above. Each chain now has its own shared pool of free API calls available to all Free tier users collectively, rather than a separate allocation per API key.

Once a chain’s shared pool is depleted, Free tier requests on that chain will be temporarily unavailable until the pool resets. The reset time is indicated in the [error response](https://docs.etherscan.io/resources/common-error-messages#community-free-api-limit) returned with each affected request. For higher, uninterrupted throughput, we recommend upgrading to [API Pro](https://etherscan.io/apis).

***

## Moonbeam Mainnet, Moonriver Mainnet, & Moonbase Alpha Testnet deprecation

**Updated:** July 15, 2026

**Effective date:** July 31, 2026

API support for the following chains will be deprecated:

* Moonbeam Mainnet (chainid: 1284)
* Moonriver Mainnet (chainid: 1285)
* Moonbase Alpha Testnet (chainid: 1287)

After the effective date, API requests to these chains will no longer be supported.

**May 2026**

## \[Upcoming Change] Reduced Maximum Records Per Request on the Free API Tier

**Updated:** May 1, 2026

**Effective date:** July 1, 2026

The maximum number of records returned per request will be reduced from **10,000 to 1,000** for **Free tier API users**. This change affects the following endpoints:

* [Get Beacon Chain Withdrawals by Address](https://docs.etherscan.io/api-reference/endpoint/txsbeaconwithdrawal)
* [Get Blocks Validated by Address](https://docs.etherscan.io/api-reference/endpoint/getminedblocks)
* [Get ERC20 Token Transfers by Address](https://docs.etherscan.io/api-reference/endpoint/tokentx)
* [Get ERC721 Token Transfers by Address](https://docs.etherscan.io/api-reference/endpoint/tokennfttx)
* [Get ERC1155 Token Transfers by Address](https://docs.etherscan.io/api-reference/endpoint/token1155tx)
* [Get Ethereum Nodes Size](https://docs.etherscan.io/api-reference/endpoint/chainsize)
* [Get Event Logs by Address](https://docs.etherscan.io/api-reference/endpoint/getlogs)
* [Get Internal Transactions by Address](https://docs.etherscan.io/api-reference/endpoint/txlistinternal)
* [Get Normal Transactions By Address](https://docs.etherscan.io/api-reference/endpoint/txlist)
* [Get Plasma Deposits by Address](https://docs.etherscan.io/api-reference/endpoint/txnbridge)

**What you need to do:** Update your integration for the above endpoints to paginate records in batches of 1,000 or fewer.

**Note:** If your application does not use any of the endpoints listed above, no action is required.

***

## \[Upcoming Change] Get Internal Transactions by Block Range Endpoint Moving to Pro Plans

**Updated:** May 1, 2026

**Effective date:** July 1, 2026

[Get Internal Transactions by Block Range](https://docs.etherscan.io/api-reference/endpoint/txlistinternal-blockrange) will be moved to Pro endpoint.

**What you need to do:** If your application relies on this endpoint, check your plan tier and upgrade if needed, or update your integration.

**Note:** If your application does not use any of the endpoints listed above, no action is required.

**April 2026**

## Scroll Mainnet & Sepolia Testnet deprecation

Scroll Mainnet (chainid: 534352) and Scroll Sepolia Testnet (chainid: 534351) API support will be deprecated effective April 16, 2026.

After this date, API requests to these chains will no longer be supported.

**February 2026**

## MemeCore Formicarium Testnet migration

MemeCore Formicarium Testnet (chainid: 43521) has migrated to Insectarium Testnet (chainid: 43522) effective February 25, 2026.

API requests should now use the Insectarium Testnet (chainid: 43522) endpoint.

***

## Swell Mainnet & Testnet deprecation

Swell Mainnet (chainid: 1923) and Swell Testnet (chainid: 1924) API support has been deprecated effective February 25, 2026.

API requests to these chains are no longer supported.
