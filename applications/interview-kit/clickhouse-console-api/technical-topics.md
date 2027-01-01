# Likely technical topics — Console Core API

Each topic comes from a line in the job post. For each: what they will probe, what Chenzo can really say, and the gap to admit.

## 1. Public API as a product
Posted: "design and build customer-facing interfaces, keep them consistent and backward compatible as the platform grows."
- Real work: Aave Health Feed — two versioned endpoints (`GET /v1/health`, `GET /v1/health/{address}`), one OpenAPI contract at `/openapi.json`, explicit error rule (503 on a failed read), API key auth, a free tier and a paid plan.
- Likely questions: versioning in the path vs headers; how to deprecate; what is a breaking change; how to keep docs and code in sync; error formats.
- Honest limit: he has done this on a small one-person API, not across many contributing teams.

## 2. OpenAPI-driven contract, validation, code generation
Posted: "spec-driven validation, compatibility checks and code generation."
- Real work: the feed's OpenAPI file as the contract; Node.js callers built from provider contracts in this repo; build and check scripts (`scripts/build-catalog.js`, `scripts/check-catalog.js`).
- Likely questions: how to detect a breaking change in a spec; lint rules; generated clients; contract tests.
- Honest limit: no CI compatibility gate at team scale, no published code generator.

## 3. Failure containment and fail-closed design
Posted: "a smaller blast radius for failures", "failure containment".
- Real work: the feed returns 503 and never a stale or zero number; the pinned block proves which state was read; the engine uses a gas ceiling, a profit floor and a price-impact cap, and a receipt for every state change.
- Likely questions: retries and timeouts; what happens when a dependency is down; how to stop a wrong value from looking valid; idempotency.
- Honest limit: small systems; no multi-region or shared-dependency isolation at ClickHouse scale.

## 4. Reliability of long-running, multi-step operations
Posted: "reliable execution of long-running, multi-step operations", nice to have "retries, idempotency, reconciliation of desired and actual state."
- Real work: Supabase Postgres ledger with queues, events and audit rows; receipts for every state change; one pinned block per read.
- Likely questions: state machine for a multi-step operation; idempotency keys; how to recover after a crash; reconcile desired and actual state.
- Honest limit: not built at control-plane scale. Answer with the plan and say so.

## 5. Multi-tenant, multi-region services
Posted: "rate limiting, caching, fair use between tenants and protection of shared dependencies", "stronger isolation between tenants."
- Real work: per-key daily and monthly call limits on the feed; API key in the `X-API-Key` header.
- Likely questions: per-tenant quotas; noisy neighbor; cache keys and invalidation; circuit breakers; fairness.
- Honest limit: no multi-tenant limiter built. Give the design and name it as a plan.

## 6. Production operations: databases, caches, queues, tracing, metrics, SLOs
Posted: "define service-level objectives, instrument your services, and take part in the on-call rotation."
- Real work: Cloudflare Workers, D1, Supabase Postgres, a queue table and audit rows; a failure is countable because it returns 503.
- Likely questions: what SLO would you set for this API; what metrics matter (error rate, p50/p99 latency, 503 count, block lag); runbooks; how to debug a live issue.
- Honest limit: no formal SLO or on-call rotation on record. Say yes to on-call, say it is new.

## 7. TypeScript and Node.js
Posted: "strong TypeScript and Node.js skills."
- Real work: the whole stack — feed, keeper, engine, catalog scripts, MCP callers — is TypeScript/Node.js. Scripts run on Node 24.
- Likely questions: async and error handling; typing API boundaries; tests; Node runtime behavior (event loop, streaming, timeouts); the deliverable of any live exercise.
- Limit: any live coding or take-home must be Chenzo's own.

## 8. Developer tooling and AI agents (nice to have)
Posted: "Terraform providers, CLIs, SDKs, or integrations for AI agents such as MCP servers."
- Real work: MCP catalog of 75 providers in this repo, callers for property, people, accounts, vehicle, public records and grants; two grant MCP servers wired live on 2026-12-31.
- Likely questions: what an MCP tool schema looks like; auth for agents; how to keep agent calls safe and rate limited.
- Honest limit: no Terraform provider, no published SDK, no shipped CLI product. Says so.

## 9. ClickHouse basics (nice to have; do a short review before the call)
- He has no production ClickHouse use on record. Learn enough to speak plainly: column-oriented storage, MergeTree table engine, SQL for analytics, ClickHouse Cloud, materialized views, primary key index vs traditional row store. Do not present study as experience.

## 10. System design practice prompts to rehearse (alone, out loud)
- Design the public API for creating and scaling a managed database service, with idempotent long-running operations.
- Add per-tenant rate limits to an API shared by many teams, and stop one tenant from starving the rest.
- Design a backward-compatible version bump for a widely used REST endpoint, with a deprecation plan.
- Design a job runner that survives a worker crash mid-step and reconciles to the desired state.
- Design the read path for an endpoint that must never return stale data.

## Honest framing for every topic
Use the same pattern: "Here is what I built and what it does. Here is how I would apply it at your scale. Here is what I have not done yet." The job post rewards clear written communication and honest AI use. It does not reward invented scale.
