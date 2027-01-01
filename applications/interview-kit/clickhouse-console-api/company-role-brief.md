# Company and role brief — ClickHouse, Console Core API

Read from official pages on 2027-01-01 (California time). Sources:
- Job post: https://jobs.ashbyhq.com/clickhouse/c324f19f-67d6-43ca-97ba-4a76a98a809a
- Careers and official interview process: https://clickhouse.com/careers
- Applicant privacy notice: https://clickhouse.com/legal/applicant-privacy-notice

## ClickHouse (from the official careers page)
- Builds a column-oriented SQL database for analytics and real-time data, open source and as ClickHouse Cloud.
- Says it has more than 25 countries where its team lives and works, 51.6k+ GitHub stars, 5k+ customers (names Sony, Vercel, Lovable) and 3x revenue growth over the past year.
- Remote-first, distributed team with company offsites.
- Stated values: customer first, distributed, empathy at work, diversity, trust.

## The role
- Title: **Sr. Software Engineer - Console Core API** (posted 28 Dec 2026).
- Pay: **USD 175,000–230,000** for US-based roles. Placement depends on qualifications and location; a premium range may apply in the San Francisco Bay Area, Seattle and New York City metro.
- Remote, full time, Engineering. Location list: United States, France, Germany, Ireland, Italy, Portugal, Spain, Sweden, United Kingdom.
- Team: the API team owns the programmatic interface to ClickHouse Cloud — the public API, the Terraform provider and the CLI. Customers, partners and AI agents use them. Every Cloud product team exposes features through this interface, so the API team sets the standards and builds the tooling other teams rely on.

### What the role does
- Design, build and evolve public API features end to end: contract, implementation, authorization, documentation, versioning and deprecation, plus matching Terraform and CLI support.
- Build standards and tooling for consistency across many contributing teams: spec-driven validation, compatibility checks, code generation.
- Scale and harden multi-tenant, multi-region services: rate limiting, caching, fair use between tenants, protection of shared dependencies.
- Work on control plane architecture: tenant isolation, failure containment, reliable execution of long-running multi-step operations.
- Run what they build: SLOs, instrumentation, on-call rotation, incident investigations.
- Use customer, partner and internal feedback to decide what to build next; write RFCs before large changes.

### What the role asks for ("What you bring")
- 6+ years of backend engineering, including large distributed systems under high traffic, with consistency, availability and failure modes.
- Strong TypeScript and Node.js — or the same depth in another backend language and readiness to work in TypeScript.
- Large public APIs as highly available, fault-tolerant services: OpenAPI-driven contracts, versioning, backward compatibility.
- Operating production services: databases, caches, queues, tracing, metrics, SLOs.
- A data-driven approach: define success, measure impact with operational and product metrics.
- Clear written communication: design documents, RFCs, code review.
- Uses AI coding tools such as Claude Code or Cursor well and honestly.

### Nice to have
- Go or Rust; developer tooling: Terraform providers, CLIs, SDKs, MCP servers or other AI-agent integrations; open-source work.
- A SaaS company like ClickHouse (managed database, data platform, developer platform, cloud infrastructure).
- Reliable long-running multi-step operations: retries, idempotency, reconciliation of desired and actual state.
- Tenant isolation in a large multi-tenant system.
- AWS, Kubernetes or ClickHouse; basic React.

## Official interview process (clickhouse.com/careers, read 2027-01-01)

The careers page publishes these seven steps and says a real person reads each application:

1. **Apply** — through the website or an external job board.
2. **Intro call with a recruiter** — a conversation about you, the role and what you are looking for.
3. **Meet your hiring manager** — daily role expectations and the depth of your experience and skills.
4. **Meet the team** — talk with a future teammate about current projects and your relevant skills.
5. **Meet leadership** — how the team contributes to ClickHouse's larger milestones and customer goals.
6. **Offer** — a professional reference check and offer conversation.
7. **Welcome aboard.**

The official page does **not** publish a coding test, a take-home or a system design round for this role. Third-party sites report take-homes and pair programming for ClickHouse, but those are unverified candidate reports, not ClickHouse statements. Treat any take-home or live coding as possible and be ready to do it yourself.

## Application form (live Ashby form, checked 2027-01-01)
Required (`*`): Name, Email, Resume file, Your Location, sponsorship Yes/No ("Do you require sponsorship by an employer for your right to work in your current location?"), AI consent Yes/No ("By selecting Yes, I am consenting to the use of AI for evaluating my candidacy.").
Optional: LinkedIn profile, personal website, or GitHub URL. Voluntary US EEO: gender, race, veteran status (may decline).

## Fit, honestly
- Strong matches: TypeScript/Node.js; a live public API with an OpenAPI contract and versioned paths; a fail-closed failure rule; AI coding tools; MCP and agents.
- Real gaps: the resume shows one role since 2024, not 6+ years; scale is small and one-person; no Terraform provider, Go, Rust, Kubernetes, AWS or production ClickHouse on record; no formal on-call or SLO work on record.
- Do not hide the gaps. The answers in the bank state them plainly. Also confirm before the call: US work authorization (he has a US ID and no passport) and whether he needs sponsorship.
