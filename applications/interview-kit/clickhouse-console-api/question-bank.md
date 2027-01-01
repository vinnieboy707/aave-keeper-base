# Question bank — ClickHouse - Sr. Software Engineer, Console Core API

Generated from `question-bank.json`. Do not edit by hand; run `node copilot.mjs --markdown`.

Updated: 2027-01-01 (California time). Owner: Vincent Edward Hernandez Jr. (Chenzo).

## Rules
- Answers use only Chenzo's real facts: Ukiah, California; phone 707-367-5616; vinnieboy707@gmail.com; LinkedIn https://www.linkedin.com/in/vincent-hernandez-200870459; GitHub https://github.com/vinnieboy707; V.C. Consulting LLC; one role since 2024; independent study, no degree.
- Never invent a degree, a company employer, a job title, a year count, a customer, a revenue number or a metric that is not in this file.
- If a question needs a fact that is not in this file, say so and give the short honest answer instead of guessing.
- Any take-home, live coding or whiteboard answer must be Chenzo's own work. The copilot suggests words; it does not take the test for him.
- Chenzo speaks every answer. He says out loud if he uses AI help. ClickHouse asks for honest AI use in the job post.

## Facts only Chenzo may not change

- Legal name: Vincent Edward Hernandez Jr. (goes by Chenzo)
- Location: Ukiah, California, United States
- Email: vinnieboy707@gmail.com | Phone: 707-367-5616
- LinkedIn: https://www.linkedin.com/in/vincent-hernandez-200870459
- GitHub: https://github.com/vinnieboy707
- Entity: V.C. Consulting LLC
- Role on resume: Systems Architect / AI & Automation Engineer, Ukiah, CA, 2024 - Present
- Education: Independent study in Software Engineering, AI Systems, and Applied Data Infrastructure. No degree is claimed.
- Work authorization: Needs Chenzo's own answer (US ID; no passport). Do not answer this for him.
- Skills: TypeScript and Node.js, Solidity, Aave V3, flash loans, DeFi data, Cloudflare Workers and D1, Supabase and Postgres, Python, MCP and agents, API integration

### Gaps to admit, never hide
- **years**: The resume shows one role since 2024. He cannot show 6+ years of employment. Do not claim it.
- **scale**: He has not run a large multi-tenant control plane at ClickHouse scale. The API is a small, one-person product.
- **clickhouse_production**: No production ClickHouse experience on record. Do not claim it.
- **go_rust**: No Go or Rust project on record. Skills list has TypeScript/Node.js, Python, Solidity.
- **open_source**: No public open-source contribution list on record. GitHub account: vinnieboy707.

## Questions and answers

### 1. Intro: Tell me about yourself. / Walk me through your background.

I am Vincent Hernandez. I also go by Chenzo. I live in Ukiah, California. Since 2024 I have built and run my own systems under V.C. Consulting LLC: a TypeScript and Solidity Aave keeper, an Arbitrum arbitrage engine called Chronos, and Aave Health Feed, a live paid REST API on Cloudflare Workers. Before that I studied on my own in software engineering, AI systems and applied data infrastructure. I did not get a degree. Most of what I know comes from building systems that run in production and fail the right way.

- Source: Resume 2026-12-31; 16VC submission; Aave Health Feed product page
- Honesty note: Do not add years, employers or a degree. One role since 2024.

### 2. Motivation: Why ClickHouse? Why this role?

The role is about treating an API as a product. That is how I built Aave Health Feed. Each call reads one pinned block, proves which block it used, and returns 503 instead of a stale or zero number. I want to work on a public API that many teams and AI agents depend on, and on the standards, compatibility checks and failure containment around it. I also want to be tested at a bigger scale than a one-person product can reach.

- Source: Job post: About the team, About the role, What you will do
- Honesty note: Do not claim ClickHouse users, contributions or production ClickHouse work.

### 3. Project: What is Aave Health Feed? Walk me through a project you are proud of.

Aave Health Feed is a paid REST API that runs on Cloudflare Workers. It reads Aave V3 account health for a 97-account Ethereum mainnet watchlist: accounts with at least $100k of debt. Each call reads the Aave V3 Pool at one pinned block. It returns health factor, total debt, total collateral, liquidation threshold, the nominal 5% liquidation bonus and the block used. There are two endpoints: GET /v1/health for the full list, lowest health factor first, and GET /v1/health/{address} for one account. A failed read returns 503. It never returns a stale or zero number. It has an OpenAPI file, an API key in the X-API-Key header, a free tier of 100 calls a day, and a paid plan at $29 a month for up to 300,000 calls.

- Source: Product page and OpenAPI, read 2026-12-31; QVeris email text
- Honesty note: No customers and no revenue yet. Say so if asked.

### 4. Design principle: What does fail closed mean and how do you apply it?

Fail closed means a failed read must not look like a valid answer. In the feed, if any leg of the read fails, the call returns 503 and no numbers. It does not fall back to the last value or to zero. In the keeper and the arbitrage engine, the rule is the same: a gate blocks the trade when a check cannot be proved. There is a gas ceiling, a profit floor and a price-impact cap, and every state change writes a receipt. A missing receipt means the change did not happen.

- Source: Product page; resume ArbiBot entry; 16VC answers
- Honesty note: Use only these named gates. Do not add others.

### 5. API design: How do you design versioning, backward compatibility and deprecation in a public API?

In the feed I put the version in the path: /v1/health. I keep one OpenAPI file as the contract. My rule for breaking changes is: do not break v1 in place. Add a new field or a new path, keep the old one until it is gone in practice, and document the change. A field that can go missing, like the pinned block, must never be silently wrong. On the error side I use explicit codes. The contract says 503 means the read failed, so clients can tell a failed read from real data. At ClickHouse scale I would want spec-driven validation and compatibility checks in CI so many teams cannot drift from the contract. I have not run that at ClickHouse scale yet, so I would be learning their tooling.

- Source: Feed endpoints and OpenAPI; job post: spec-driven validation, compatibility checks
- Honesty note: Do not claim a deprecation process he has not run. Say it is the rule he follows on a small API.

### 6. API design: How do you handle authentication, rate limiting and fair use between tenants?

The feed uses an API key in the X-API-Key header. Each key has a daily call limit: 100 calls a day on the free tier and up to 300,000 calls a month on the paid plan. That is a simple quota per key. I have not built a multi-tenant rate limiter with shared dependencies and per-tenant fair use. If I had to, I would start from per-tenant quotas at the edge, separate credentials per tenant, and a hard timeout and failure cap around shared dependencies so one noisy caller cannot take the rest down. I would measure the result with error rate and latency per tenant.

- Source: Product page price and auth; job post: rate limiting, fair use between tenants
- Honesty note: The simple quota is real. The multi-tenant design is a stated plan, not built work.

### 7. Reliability: How do you make long-running, multi-step operations reliable?

I have not run a long multi-step control-plane operation at ClickHouse scale. The closest real work is the ledger: a Supabase Postgres ledger with queues, events and audit rows, and a receipt for every state change in the engine. The rules I would use for a long operation are: store the state of each step in the database, give each step an idempotency key so a retry does not repeat a side effect, and keep reading actual state so you can tell how far a step got and reconcile it to the desired state. If a step is unknown, do not mark it done. That is the same fail-closed rule as the feed.

- Source: Draft application text (ledger, receipts); job post nice to have: retries, idempotency, reconciliation
- Honesty note: The ledger and receipts are real. The multi-step control-plane work is not built yet. Say so.

### 8. Operations: How do you define SLOs and instrument a service you run?

I have not set formal SLOs on a large service. I have run my own services in production and kept them honest: the feed returns 503 on a failed read so a failure is visible and countable, and the engine writes receipts so each change can be checked. The next step I would take for a service like the Console API is to define success as availability of the read and the write path, and a failure budget. Then measure error rate, p50 and p99 latency, and how many reads failed and returned 503. I would also track the pinned-block lag for the feed. On-call is new to me at this scale, but I have had to find and fix my own production failures alone.

- Source: Job post: SLOs, tracing, metrics, on-call; real work: 503 rule, receipts
- Honesty note: No formal SLO or on-call rotation on record. Do not claim one.

### 9. Databases: How do you model relational data and use Postgres in production?

I use Postgres through Supabase for a ledger, with queues, events and audit rows. I also use Cloudflare D1. My habits: keep tables small and explicit, store a row for every important event so history can be rebuilt, and use a transaction so a change and its receipt land together. For a public API I would keep the request and response shapes in the contract and not leak table columns directly. I have less experience with very large Postgres deployments and sharding, so I would lean on the team there.

- Source: Skills list; draft application text; resume skills
- Honesty note: Do not claim ClickHouse Cloud's Postgres scale experience.

### 10. AI use: How do you use AI coding tools, and how do you stay honest about them?

I use AI coding tools every day. They are part of how I build. My rule is to say what the AI wrote and what I checked myself. I do not paste code I cannot explain. For a shared API, I would require that the test and the contract are reviewed by a person, and that any AI-written change says so in the pull request. The job post asks for honest use, and this is it.

- Source: Job post: use AI coding tools well and honestly; resume summary
- Honesty note: Do not claim a tool, volume or speed number that is not measured.

### 11. Teamwork: Tell me about how you write design docs and work across teams.

Most of my work is solo, so my coordination is written. I write the rule down first: what fails, what the error code is, and what must never happen. For example, the feed README and contract say that a failed read returns 503 and never a stale value. For a big change across teams, I would write an RFC-style note: the problem, the options, what stays backward compatible, and what breaks. Then I would ask for review before the change lands. I have not worked inside a large engineering org yet, so I would be learning the review and RFC habits of the team.

- Source: Draft application text; job post: RFCs and clear written communication
- Honesty note: Solo work is the truth. Do not claim committee or cross-team RFC experience.

### 12. Nice to have: What is your experience with MCP servers and AI agents?

I build with MCP and agents. This repo is a Node.js data API and MCP catalog of 75 providers with callers and check scripts. On 2026-12-31 I wired two grant MCP servers into it, GrantSonar and GrantSights, called both live, and saved the results with California time and the source tool. I also use agents to run parts of my own work. The job post lists MCP servers as a nice to have, and this is the part I have done most recently.

- Source: This repo: catalog/providers.json (75 providers), callers/mcp-grants.js, applications/research/grant-portals-mcp.md
- Honesty note: Do not claim an MCP server of his own shipped to other users unless it exists in the repo.

### 13. Nice to have: Have you built Terraform providers, CLIs or SDKs?

I have not built a Terraform provider or a published SDK. I have built Node.js callers around an OpenAPI contract and small scripts and tools to check and build the catalog in this repo. I understand the idea: the API contract comes first, and the Terraform resource and the CLI are generated or checked against the same contract. I would be glad to learn Go and the Terraform provider flow on the job.

- Source: Repo scripts; job post nice to have
- Honesty note: No Terraform provider on record. Say so plainly.

### 14. Nice to have: What is your Go or Rust experience?

I have not shipped a Go or Rust project. My main language is TypeScript and Node.js, with Python and Solidity. I have not used Go or Rust in production. I can read code and learn a language when the work needs it, but I would not claim depth I do not have.

- Source: Skills list; resume
- Honesty note: No Go or Rust claim. The job post accepts depth in another backend language with readiness to work in TypeScript; that is where he fits.

### 15. Nice to have: What is your experience with ClickHouse, Kubernetes or AWS?

I have not used ClickHouse, Kubernetes or AWS in production. I run on Cloudflare Workers, D1, Supabase and public RPC. I am applying to the API team because the work is a TypeScript and Node.js public API and the control plane around it. I would be glad to learn ClickHouse and the cloud stack the team runs on. I will not claim experience I do not have.

- Source: Facts list; job post nice to have
- Honesty note: Do not claim any ClickHouse, Kubernetes or AWS production work.

### 16. Gap: The role asks for 6+ years of backend engineering. How many years do you have?

My resume shows one role since 2024 under my own company. I cannot show six years of employment, so I will not claim them. What I can show is live systems that run in production: the Aave keeper, the arbitrage engine and Aave Health Feed, a paid API with a contract, versioning, auth, a fail-closed read rule and a real price. That work is narrower than ClickHouse wants, mostly one-person and smaller scale. I am looking for the chance to do it at your scale, and I expect to be tested on it.

- Source: Resume 2024 - Present; job post: 6+ years requirement
- Honesty note: This is the honest answer. Do not inflate the years or call the projects a team.

### 17. Gap: Have you worked on large distributed systems under high traffic?

No, not at ClickHouse scale. My systems are small. The feed covers 97 accounts and runs on Cloudflare Workers. The engine runs on Arbitrum. I understand the tradeoffs between consistency and availability in the cases I build: a pinned block gives one consistent snapshot, and a failed read returns 503 instead of an answer that might be wrong. I have not carried a large multi-region service under high traffic. I would learn that on your team and take on-call for it.

- Source: Product page; job post requirements
- Honesty note: Do not claim scale, traffic numbers or multi-region work.

### 18. Behavioral: Tell me about your hardest technical problem or a failure you fixed.

The problem I care most about is a wrong number that looks right. A Aave account read can fail at one step. If the API returns the last value or zero, a liquidation bot can act on a false health factor. I built the feed around that: read the Pool at one pinned block, return the block in the answer, and return 503 if any leg fails. I also built tests around the same rule for the fail-closed gates in the engine. The tradeoff is that the API refuses to answer more often and a client must handle 503. I chose that on purpose.

- Source: Aave Health Feed product page; resume; 16VC answers
- Honesty note: Do not invent an outage, a dollar loss or a recovery time.

### 19. Behavioral: Tell me about a time you owned a problem end to end.

Aave Health Feed is the clearest one. I found the problem, designed the two endpoints and the OpenAPI contract, wrote the fail-closed rule, built it on Cloudflare Workers, priced it, wrote the docs and listed it for sale. I also wrote the outreach to try to get buyers, and the grant application to pay for RPC access. No one assigned the parts. That is how I work: the design, the ship and the operation are the same job.

- Source: Product page; 16VC submission; QVeris and buyer email drafts
- Honesty note: No team, no manager. Say it is one-person work.

### 20. Behavioral: What is your biggest weakness?

I have worked alone for most of my time, so I have less experience with code review and with the pace of a large shared codebase. I am used to making the call and shipping. In a team I will need to slow down, write the design first and ask for review. I have started to do that by writing the rule and the RFC-style note before a change. The second weak spot is that my scale experience is small, and I am here to fix that.

- Source: Resume; job post: RFCs and code review
- Honesty note: Do not use a fake weakness that is a strength.

### 21. Logistics: What are your salary expectations?

The posted range for this role is USD 175,000 to 230,000 for the United States. I am applying within that range. I would like to hear how the team places a candidate in it based on the interview.

- Source: Job post compensation: $175K - $230K
- Honesty note: Do not name a different number without Chenzo's decision.

### 22. Logistics: Where are you located and do you need sponsorship?

I live in Ukiah, California. The role allows the United States and I am in the US. For sponsorship and work authorization, Chenzo answers that himself from the facts on the application.

- Source: Facts list: Ukiah, California; US ID, no passport; willing to travel
- Honesty note: Do NOT answer sponsorship or work authorization for him. This is one of the open questions only Chenzo can answer.

### 23. Operations: Are you comfortable with on-call and incident work?

Yes, I am willing to take part in an on-call rotation. I have not been in a formal rotation before. I have had to find and fix failures in my own production systems, often alone. I would want to learn the runbooks and the escalation path first.

- Source: Job post: on-call rotation; facts list: willing to travel
- Honesty note: No formal on-call on record.

### 24. Process: How will you handle a take-home or a live coding test?

I will do a take-home and any live coding myself. That work must be my own. An AI helper can point me to my own notes, but it does not write the answer I hand in, and I will say what tools I used if asked.

- Source: Kit rule
- Honesty note: If Chenzo wants an AI to do the test for him, the answer is no. It can get him rejected or banned.

### 25. Ethics: Are you using an AI or notes right now?

Yes. I keep a written notes file of my own facts and project details and I use an AI tool to help me find them during the call. I speak every answer myself and I do not read a script. The code I write in a test is my own.

- Source: Kit rule: honesty about AI use
- Honesty note: Do not hide it. The job post asks for honest AI use. A hidden AI that answers for him is a ban risk.

### 26. Background: What is your education? Do you have a computer science degree?

I do not have a degree. My resume lists independent study in software engineering, AI systems and applied data infrastructure. I learned by building and running my own systems.

- Source: Resume education line
- Honesty note: Never invent a degree, school or certificate.

### 27. Background: Who do you work for now?

I work for myself through V.C. Consulting LLC. My resume lists the role as Systems Architect / AI & Automation Engineer in Ukiah, California, from 2024 to the present. I build and run the keeper, the Chronos engine and Aave Health Feed.

- Source: Facts list: V.C. Consulting LLC; resume
- Honesty note: No other employer on record. Do not invent one.

### 28. Closing: What questions do you have for us?

Three questions. One: what does the API team use today to check that a change stays backward compatible across many contributing teams? Two: how does the team decide which long-running operations need a new architecture first, and where does the blast radius hurt most now? Three: what does the first 90 days look like for this role, and what would make you say the hire went well?

- Source: Job post: What you will do; About the role
- Honesty note: These are questions about the posted work, not guesses about their private systems.

