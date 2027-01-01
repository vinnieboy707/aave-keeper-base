# Vincent Edward Hernandez Jr. (Chenzo) - Tailored Resume for Resend

Target role: Backend Engineer, Trust and Safety (USD 165K-220K). Source PDF: `Vincent_Edward_Hernandez_Jr_Resume_Resend_2027-01-01.pdf`.

Ukiah, California | 707-367-5616 | vinnieboy707@gmail.com | linkedin.com/in/vincent-hernandez-200870459 | github.com/vinnieboy707 | V.C. Consulting LLC

## Professional Summary

Systems builder focused on fail-safe design and reliable backend systems. I build and run a paid REST API with an explicit error contract, an Arbitrum arbitrage engine with receipt-verified profit accounting and fail-closed gates, and an Aave V3 keeper. Every state change writes a receipt, and a missing receipt means the change did not happen. I treat a wrong number that looks right as a bug. Independent study; no degree. I use AI coding tools daily and say what they wrote.

## Skills

TypeScript, Node.js, fail-safe design, queues and async work, distributed systems, Postgres and Supabase, relational data modelling, API design, REST contracts, Cloudflare Workers and D1, Solidity, Python, MCP and agents, API integration, written communication.

## Professional Experience

Systems Architect / AI & Automation Engineer - V.C. Consulting LLC, Ukiah, CA - 2024 to Present

- Built and run Aave Health Feed: a paid REST API on Cloudflare Workers with a strict error contract (503 on a failed read, never a stale or zero number), versioned endpoints and API-key auth.
- Built and run an Arbitrum arbitrage engine (Chronos) with receipt-verified profit accounting and fail-closed gates: gas ceiling, profit floor, price-impact cap. A receipt for every state change.
- Built and run an Aave V3 keeper in TypeScript and Solidity.
- Built and run a Supabase Postgres ledger with queues, events and audit rows; transactions so a change and its receipt land together.
- Built a Node.js data API and MCP catalog of 75 providers with build and check scripts (this repo).
- Wrote the rules down first: what fails, what the error code is, and what must never happen.

## Selected Projects

- Aave Health Feed - Aave V3 Health API. Paid REST API with a strict error contract and fail-closed reads.
- ArbiBot / Chronos - financial signal detection with receipt-verified profit accounting and fail-closed gates.
- aave-keeper-base - Aave keeper in TypeScript and Solidity, running in production.
- Supabase Postgres ledger - queues, events and audit rows.
- MCP and data API catalog - Node.js catalog of 75 providers with callers and check scripts (this repo).

## Education

- Independent Study - Software Engineering, AI Systems, and Applied Data Infrastructure.
- No degree is claimed.

## Honesty notes (not on the resume body)

- One role since 2024; no 8+ years claimed.
- No AWS, CDK or Datadog experience on record; runs on Cloudflare Workers, D1, Supabase and public RPC.
- No formal on-call rotation yet; willing to join one and learn the runbooks first.
- No large engineering team led; most work is solo.
- No formal SLO or incident process on record at scale.
