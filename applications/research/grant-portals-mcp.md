# Grant portals wired — live search results (2026-12-31, California time PST)

Both portals are free, read-only MCP servers over HTTP with no key. Both are added to the data API catalog (`catalog/providers.json`, `catalog/parts/grants.json`, `callers/mcp-grants.js`) and the catalog check passes (75 providers).

## 1. GrantSonar MCP — https://grantsonar.com/api/mcp
- Free, no key, 200 calls a day (user-provided limit; the server instructions confirm anonymous read-only tools `search_grants` and `get_grant`).
- initialize: HTTP 200, server `grantsonar` 1.0.0, protocol 2025-03-26 (read 15:43 PST).
- Live searches run (all in California time):
  - 15:45 PST — query "Aave DeFi API for liquidation risk data, small business, California", limit 10 — ERROR: `{"error": "Search temporarily unavailable"}`.
  - 15:58 PST — query "software API developer small business California", limit 10 — 0 results (method: keyword).
  - 15:58 PST — query "small business software", limit 10 — 0 results (method: keyword).
  - 15:58 PST — query "Aave V3 liquidation risk API for Aave keepers", limit 10 — 0 results (method: keyword).
  - 15:59 PST — query "small business technology startup", limit 8 — 0 results (method: keyword).
  - 15:59 PST — query "business", limit 5 — 5 results, method: keyword. Top results were not a fit: (1) "USDOE CEDS Implementation Grant" (Northeast Oregon Economic Development District), close 2026-12-31; (2) "April 1, 2027 - March 31, 2028 - Veterans Scratch-Off Lottery Ticket Program" (Illinois Department of Veterans' Affairs); others not shown in the truncated read. No result matched Aave, DeFi, API or software.
- Verdict: the endpoint responds and accepts calls, but its search returned 0 records for every specific query tried and one transient error. Do not rely on it alone.

## 2. GrantSights MCP — https://mcp.grantsights.com/mcp
- Free, no account, 60 requests a minute. Keep credit and links; no bulk copying.
- initialize: HTTP 200, server `grantsights` 0.9.3, protocol 2024-11-05 (read 15:43 PST).
- Live search 1 — 15:44 PST — query "SBIR STTR small business software California", state CA, limit 10:
  - 3 records; the tool said no record matched every word and these match "sbir sttr business":
    1. "NSF Small Business Innovation Research / Small Business Technology Transfer Phase I, Phase II, Fast-Track Programs: A Pilot Emphasis on Scientific Instrumentation" — U.S. National Science Foundation, open call, apply by 2027-03-04. Record `grants-gov-362551`; official source https://www.grants.gov/search-results-detail/362551; checked 2026-12-31.
    2. "Small Business Innovation Research / Small Business Technology Transfer Phase I, Phase II, Fast-Track" — NSF, open call, apply by 2027-03-04. Record `grants-gov-364255`; official source https://www.grants.gov/search-results-detail/364255; checked 2026-12-31.
    3. "Diabetes, Digestive, Kidney Extramural Research - SBIR-STTR" — HHS, standing program, no open round on record. Record `sam-93-KSB`.
  - Note: the tool records only the calendar date; it says the cutoff time and time zone are unknown. This matches the NSF SBIR deadline already in the tracker (2027-03-04).
  - Read `eligibilityText`: PI must have a legal right to work for the proposing company in the US; no PI degree required. Eligibility list says "Others (see text field)".
- Live search 2 — 15:59 PST — query "small business technology startup", state CA, limit 8:
  - 3 records: (1) "NIH Small Business Technology Transfer Grant (Parent STTR [R41/R42] Clinical Trial Optional)" — NIH, open call, due 2027-01-05, cutoff 5:00 p.m. local, record `grants-gov-359757`; (2) USDA SBIR/STTR program — standing program, record `sam-10-212`; (3) NIH SBIR Phase IIB Bridge Awards forecast — not yet open, record `grants-gov-359726`. None fits Aave/DeFi API work better than the NSF SBIR already tracked.

## Catalog entries added
- `grantsonar-mcp` — category Grants, status live, resale ALLOWED, key_env null, caller `callers/mcp-grants.js:grantsonarSearch`, read_time 2026-12-31T16:00:00-08:00.
- `grantsights-mcp` — category Grants, status live, resale ALLOWED, key_env null, caller `callers/mcp-grants.js:grantsightsSearch`, read_time 2026-12-31T16:00:00-08:00.

## Checks
- `node scripts/build-catalog.js` wrote 75 providers.
- `node scripts/check-catalog.js` -> PASS (exit 0).
- Live caller test at 15:59 PST: both callers ran; GrantSonar returned OK with 0 records for the default caller query; GrantSights returned OK with results.
