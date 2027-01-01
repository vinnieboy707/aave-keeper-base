# Vincent Edward Hernandez Jr. (Chenzo) - Tailored Resume for ClickHouse

Target role: Sr. Software Engineer, Console Core API (USD 175K-230K). Source PDF: `Vincent_Edward_Hernandez_Jr_Resume_ClickHouse_2027-01-01.pdf`.

Ukiah, California | 707-367-5616 | vinnieboy707@gmail.com | linkedin.com/in/vincent-hernandez-200870459 | github.com/vinnieboy707 | V.C. Consulting LLC

## Professional Summary

Systems builder focused on public APIs that fail the right way. I build and run TypeScript and Node.js services with versioned endpoints, an OpenAPI contract, explicit error codes and fail-closed reads. Live work: Aave Health Feed, a paid REST API on Cloudflare Workers that reads Aave V3 account health for a 97-account Ethereum mainnet watchlist at one pinned block and returns 503 on a failed read, never a stale or zero number. I also run an Arbitrum arbitrage engine and an Aave V3 keeper. Independent study; no degree. I use AI coding tools daily and say what they wrote.

## Skills

TypeScript, Node.js, REST API design, OpenAPI, API versioning, backward compatibility, fail-closed systems, Cloudflare Workers and D1, Supabase and Postgres, Solidity, Python, MCP and agents, API integration, written RFC-style notes.

## Professional Experience

Systems Architect / AI & Automation Engineer - V.C. Consulting LLC, Ukiah, CA - 2024 to Present

- Built and run Aave Health Feed: a paid REST API on Cloudflare Workers with two versioned endpoints (GET /v1/health and GET /v1/health/{address}), an OpenAPI contract, API-key auth in the X-API-Key header, a free tier of 100 calls a day and a paid plan of $29 a month for up to 300,000 calls. Reads Aave V3 account health for a 97-account Ethereum mainnet watchlist at one pinned block. Returns 503 on a failed read; never a stale or zero number.
- Built and run an Arbitrum arbitrage engine (Chronos) with receipt-verified profit accounting and fail-closed gates: a gas ceiling, a profit floor and a price-impact cap. A receipt for every state change.
- Built and run an Aave V3 keeper in TypeScript and Solidity.
- Built and run a Supabase Postgres ledger with queues, events and audit rows.
- Built a Node.js data API and MCP catalog of 75 providers with build and check scripts (this repo), including live grant MCP callers.
- Wrote RFC-style notes before changing shared behaviour: the feed contract states that a failed read returns 503 and never a stale value.

## Selected Projects

- Aave Health Feed - Aave V3 Health API. Live paid REST API on Cloudflare Workers. Two versioned endpoints, OpenAPI contract, API-key auth, fail-closed read rule, free and paid tiers. No paying customer and no revenue yet.
- ArbiBot / Chronos - Financial signal detection on digital asset markets. Receipt-verified profit accounting, fail-closed gates, a receipt for every state change.
- aave-keeper-base - Aave keeper built with TypeScript and Solidity. Runs in production.
- MCP and data API catalog - Node.js catalog of 75 data and MCP providers with callers and check scripts (this repo).
- FHA Housing Simplified, LienScout Pro, Nexus API Bank, Hydra Security Suite - decision logic, public-data filtering, integration framework, defensive security tools.

## Education

- Independent Study - Software Engineering, AI Systems, and Applied Data Infrastructure.
- No degree is claimed.

## Honesty notes (not on the resume body)

- One role since 2024; no 6+ years claimed.
- No large multi-tenant control plane at ClickHouse scale; the API is a small one-person product.
- No Go or Rust project on record.
- No production ClickHouse, Kubernetes or AWS experience.
- No work inside a large engineering org; most work is solo.
