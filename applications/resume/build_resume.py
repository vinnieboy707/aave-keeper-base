#!/usr/bin/env python3
"""Build a tailored resume PDF for one of the three tracked jobs.

Usage: python3 build_resume.py <clickhouse|supabase|resend>
Output: applications/resume/Vincent_Edward_Hernandez_Jr_Resume_<Profile>_2027-01-01.pdf
"""
import sys
from pathlib import Path

from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import inch
from reportlab.lib import colors
from reportlab.platypus import (
    SimpleDocTemplate, Paragraph, Spacer, ListFlowable, ListItem, HRFlowable,
)

HERE = Path(__file__).resolve().parent
PAGE = letter
MARGIN = 0.7 * inch

styles = getSampleStyleSheet()
H1 = ParagraphStyle("H1", parent=styles["Heading1"], fontSize=15, spaceAfter=2, textColor=colors.HexColor("#111"))
H2 = ParagraphStyle("H2", parent=styles["Heading2"], fontSize=11.5, spaceBefore=8, spaceAfter=3, textColor=colors.HexColor("#111"))
BODY = ParagraphStyle("BODY", parent=styles["BodyText"], fontSize=10, leading=13, spaceAfter=4)
BULLET = ParagraphStyle("BULLET", parent=BODY, leftIndent=14, firstLineIndent=-10, spaceAfter=2)
SMALL = ParagraphStyle("SMALL", parent=BODY, fontSize=9, leading=11.5, spaceAfter=2)


def para(text, style=BODY):
    return Paragraph(text, style)


def bullet(text):
    return Paragraph("- " + text, BULLET)


HEADER = (
    "Vincent Edward Hernandez Jr. (Chenzo)<br/>"
    "Ukiah, California  |  707-367-5616  |  vinnieboy707@gmail.com<br/>"
    "linkedin.com/in/vincent-hernandez-200870459  |  github.com/vinnieboy707  |  V.C. Consulting LLC"
)

EDUCATION = [
    "Independent Study - Software Engineering, AI Systems, and Applied Data Infrastructure",
    "No degree is claimed.",
]

ROLES = {
    "clickhouse": {
        "title_line": "Systems Architect / AI & Automation Engineer - V.C. Consulting LLC, Ukiah, CA - 2024 to Present",
        "summary": (
            "Systems builder focused on public APIs that fail the right way. I build and run "
            "TypeScript and Node.js services with versioned endpoints, an OpenAPI contract, "
            "explicit error codes and fail-closed reads. Live work: Aave Health Feed, a paid "
            "REST API on Cloudflare Workers that reads Aave V3 account health for a 97-account "
            "Ethereum mainnet watchlist at one pinned block and returns 503 on a failed read, "
            "never a stale or zero number. I also run an Arbitrum arbitrage engine and an Aave "
            "V3 keeper. Independent study; no degree. I use AI coding tools daily and say what "
            "they wrote."
        ),
        "skills": (
            "TypeScript, Node.js, REST API design, OpenAPI, API versioning, backward "
            "compatibility, fail-closed systems, Cloudflare Workers and D1, Supabase and "
            "Postgres, Solidity, Python, MCP and agents, API integration, written RFC-style notes"
        ),
        "experience": [
            "Built and run Aave Health Feed: a paid REST API on Cloudflare Workers with two versioned endpoints (GET /v1/health and GET /v1/health/{address}), an OpenAPI contract, API-key auth in the X-API-Key header, a free tier of 100 calls a day and a paid plan of $29 a month for up to 300,000 calls. Reads Aave V3 account health for a 97-account Ethereum mainnet watchlist at one pinned block. Returns 503 on a failed read; never a stale or zero number.",
            "Built and run an Arbitrum arbitrage engine (Chronos) with receipt-verified profit accounting and fail-closed gates: a gas ceiling, a profit floor and a price-impact cap. A receipt for every state change.",
            "Built and run an Aave V3 keeper in TypeScript and Solidity.",
            "Built and run a Supabase Postgres ledger with queues, events and audit rows.",
            "Built a Node.js data API and MCP catalog of 75 providers with build and check scripts (this repo), including live grant MCP callers.",
            "Wrote RFC-style notes before changing shared behaviour: the feed contract states that a failed read returns 503 and never a stale value.",
        ],
        "projects": [
            "Aave Health Feed - Aave V3 Health API. Live paid REST API on Cloudflare Workers. Two versioned endpoints, OpenAPI contract, API-key auth, fail-closed read rule, free and paid tiers. No paying customer and no revenue yet.",
            "ArbiBot / Chronos - Financial signal detection on digital asset markets. Receipt-verified profit accounting, fail-closed gates, a receipt for every state change.",
            "aave-keeper-base - Aave keeper built with TypeScript and Solidity. Runs in production.",
            "MCP and data API catalog - Node.js catalog of 75 data and MCP providers with callers and check scripts (this repo).",
            "FHA Housing Simplified, LienScout Pro, Nexus API Bank, Hydra Security Suite - decision logic, public-data filtering, integration framework, defensive security tools.",
        ],
        "honest_gap": [
            "My resume shows one role since 2024. I cannot show 6+ years of employment and I do not claim them.",
            "I have not run a large multi-tenant control plane at ClickHouse scale. My API is a small one-person product.",
            "I have no Go or Rust project on record. My main language is TypeScript and Node.js, with Python and Solidity.",
            "I have no production ClickHouse, Kubernetes or AWS experience. I run on Cloudflare Workers, D1, Supabase and public RPC.",
            "I have not worked inside a large engineering org. Most of my work is solo.",
        ],
    },
}

ROLES["supabase"] = {
    "title_line": "Systems Architect / AI & Automation Engineer - V.C. Consulting LLC, Ukiah, CA - 2024 to Present",
    "summary": (
        "Systems builder with deep TypeScript and Node.js work on APIs, data and automation. "
        "I build and run a paid REST API on Cloudflare Workers with versioned endpoints, an "
        "OpenAPI contract, API-key auth and fail-closed reads. I also run a Supabase Postgres "
        "ledger with queues, events and audit rows, an Arbitrum arbitrage engine and an Aave V3 "
        "keeper. Independent study; no degree. I use AI coding tools daily and say what they "
        "wrote. I work alone and async, and I ship end to end."
    ),
    "skills": (
        "TypeScript, Node.js, REST API design, API versioning, pagination, error handling, "
        "OpenAPI, fail-closed systems, Supabase and Postgres, queues, events, audit rows, "
        "Cloudflare Workers and D1, Solidity, Python, MCP and agents, API integration, "
        "async and remote work"
    ),
    "experience": [
        "Built and run Aave Health Feed: a paid REST API on Cloudflare Workers with two versioned endpoints, an OpenAPI contract, API-key auth, free and paid tiers, and a fail-closed read rule (503 on a failed read).",
        "Built and run a Supabase Postgres ledger with queues, events and audit rows; transactions so a change and its receipt land together.",
        "Built and run an Arbitrum arbitrage engine (Chronos) with receipt-verified profit accounting and fail-closed gates.",
        "Built and run an Aave V3 keeper in TypeScript and Solidity.",
        "Built a Node.js data API and MCP catalog of 75 providers with build and check scripts (this repo), including live grant MCP callers.",
    ],
    "projects": [
        "Aave Health Feed - Aave V3 Health API. Live paid REST API on Cloudflare Workers. Versioned endpoints, OpenAPI contract, API-key auth, fail-closed read rule.",
        "Supabase Postgres ledger - queues, events and audit rows; transactions and history rebuild.",
        "ArbiBot / Chronos - financial signal detection with receipt-verified profit accounting and fail-closed gates.",
        "aave-keeper-base - Aave keeper in TypeScript and Solidity, running in production.",
        "MCP and data API catalog - Node.js catalog of 75 providers with callers and check scripts (this repo).",
    ],
    "honest_gap": [
        "My resume shows one role since 2024. I cannot show 5+ years of employment and I do not claim them.",
        "I have not used Nest.js, Express, Vitest, Zod, Docker or a CI pipeline in a team repo. I am ready to learn them.",
        "I have no published open-source contribution list beyond my own repos (GitHub: vinnieboy707).",
        "I have not worked inside a large engineering org. Most of my work is solo and async.",
        "I have no formal on-call rotation on record.",
    ],
}

ROLES["resend"] = {
    "title_line": "Systems Architect / AI & Automation Engineer - V.C. Consulting LLC, Ukiah, CA - 2024 to Present",
    "summary": (
        "Systems builder focused on fail-safe design and reliable backend systems. I build and "
        "run a paid REST API with an explicit error contract, an Arbitrum arbitrage engine with "
        "receipt-verified profit accounting and fail-closed gates, and an Aave V3 keeper. Every "
        "state change writes a receipt, and a missing receipt means the change did not happen. "
        "I treat a wrong number that looks right as a bug. Independent study; no degree. I use "
        "AI coding tools daily and say what they wrote."
    ),
    "skills": (
        "TypeScript, Node.js, fail-safe design, queues and async work, distributed systems, "
        "Postgres and Supabase, relational data modelling, API design, REST contracts, "
        "Cloudflare Workers and D1, Solidity, Python, MCP and agents, API integration, "
        "written communication"
    ),
    "experience": [
        "Built and run Aave Health Feed: a paid REST API on Cloudflare Workers with a strict error contract (503 on a failed read, never a stale or zero number), versioned endpoints and API-key auth.",
        "Built and run an Arbitrum arbitrage engine (Chronos) with receipt-verified profit accounting and fail-closed gates: gas ceiling, profit floor, price-impact cap. A receipt for every state change.",
        "Built and run an Aave V3 keeper in TypeScript and Solidity.",
        "Built and run a Supabase Postgres ledger with queues, events and audit rows; transactions so a change and its receipt land together.",
        "Built a Node.js data API and MCP catalog of 75 providers with build and check scripts (this repo).",
        "Wrote the rules down first: what fails, what the error code is, and what must never happen.",
    ],
    "projects": [
        "Aave Health Feed - Aave V3 Health API. Paid REST API with a strict error contract and fail-closed reads.",
        "ArbiBot / Chronos - financial signal detection with receipt-verified profit accounting and fail-closed gates.",
        "aave-keeper-base - Aave keeper in TypeScript and Solidity, running in production.",
        "Supabase Postgres ledger - queues, events and audit rows.",
        "MCP and data API catalog - Node.js catalog of 75 providers with callers and check scripts (this repo).",
    ],
    "honest_gap": [
        "My resume shows one role since 2024. I cannot show 8+ years of employment and I do not claim them.",
        "I have no AWS, CDK or Datadog experience on record. I run on Cloudflare Workers, D1, Supabase and public RPC.",
        "I have not been in a formal on-call rotation. I am willing to join one and to learn the runbooks first.",
        "I have not led a large engineering team. Most of my work is solo.",
        "I have no formal SLO or incident process on record at scale.",
    ],
}


def build(profile):
    profile = profile.lower()
    if profile not in ROLES:
        raise SystemExit(f"unknown profile: {profile}. Use clickhouse, supabase or resend.")
    r = ROLES[profile]
    display = {"clickhouse": "ClickHouse", "supabase": "Supabase", "resend": "Resend"}[profile]
    out = HERE / f"Vincent_Edward_Hernandez_Jr_Resume_{display}_2027-01-01.pdf"
    doc = SimpleDocTemplate(str(out), pagesize=PAGE, leftMargin=MARGIN, rightMargin=MARGIN,
                            topMargin=MARGIN, bottomMargin=MARGIN)
    story = []
    story.append(Paragraph("Vincent Edward Hernandez Jr. (Chenzo)", H1))
    story.append(Paragraph(HEADER.split("<br/>")[1] + "  |  " + HEADER.split("<br/>")[2], SMALL))
    # contact line
    story[-1] = Paragraph(
        "Ukiah, California  |  707-367-5616  |  vinnieboy707@gmail.com  |  "
        "linkedin.com/in/vincent-hernandez-200870459  |  github.com/vinnieboy707  |  V.C. Consulting LLC",
        SMALL,
    )
    story.append(HRFlowable(width="100%", thickness=0.6, color=colors.grey, spaceAfter=6))

    story.append(Paragraph("PROFESSIONAL SUMMARY", H2))
    story.append(Paragraph(r["summary"], BODY))

    story.append(Paragraph("SKILLS", H2))
    story.append(Paragraph(r["skills"], BODY))

    story.append(Paragraph("PROFESSIONAL EXPERIENCE", H2))
    story.append(Paragraph(r["title_line"], BODY))
    for b in r["experience"]:
        story.append(bullet(b))

    story.append(Paragraph("SELECTED PROJECTS", H2))
    for b in r["projects"]:
        story.append(bullet(b))

    story.append(Paragraph("EDUCATION", H2))
    for b in EDUCATION:
        story.append(bullet(b))

    doc.build(story)
    print(f"Wrote {out} ({out.stat().st_size} bytes)")


def main():
    if len(sys.argv) != 2:
        raise SystemExit("usage: python3 build_resume.py <clickhouse|supabase|resend>")
    build(sys.argv[1])


if __name__ == "__main__":
    main()
