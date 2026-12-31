'use strict';
// Caller location for public-record sources: corporate registry, court, UCC, permits, voter.

const { makeCaller, blocked, needsContract, needsReview, keyOnly } = require('../lib/client');

module.exports = {
  // SEC EDGAR: free, no key. Public filing data may be reused and resold. 10 requests/second.
  secEdgar: makeCaller('sec-edgar', async ({ httpRequest }) => {
    const url = 'https://data.sec.gov/submissions/CIK0000320193.json';
    const res = await httpRequest(url, {
      headers: { 'User-Agent': 'ChenzoDataCatalog/1.0 (catalog@example.com)', Accept: 'application/json' },
    });
    if (!res.ok) {
      return { ok: false, code: `UPSTREAM_HTTP_${res.status}`, message: res.text.slice(0, 240), http_status: res.status, source_url: url };
    }
    const j = res.json || {};
    return {
      summary: `SEC EDGAR read: ${j.name || 'company'} (CIK ${j.cik || '?'})`,
      data: { cik: j.cik, name: j.name, sicDescription: j.sicDescription, entityType: j.entityType },
      http_status: res.status,
      source_url: url,
    };
  }),

  // Companies House (UK): free key, no rules on use of register data. 600 requests / 5 min.
  companiesHouse: makeCaller('companies-house', async ({ getKey, httpRequest }) => {
    const key = getKey('COMPANIES_HOUSE_API_KEY');
    const url = 'https://api.company-information.service.gov.uk/search/companies?q=catalog&items_per_page=1';
    const auth = Buffer.from(`${key}:`).toString('base64');
    const res = await httpRequest(url, { headers: { Authorization: `Basic ${auth}`, Accept: 'application/json' } });
    if (!res.ok) {
      return { ok: false, code: `UPSTREAM_HTTP_${res.status}`, message: res.text.slice(0, 240), http_status: res.status, source_url: url };
    }
    const top = res.json && res.json.items && res.json.items[0];
    return {
      summary: `Companies House read: ${res.json.total_results} match(es), first: ${top ? top.title : 'none'}`,
      data: top || null,
      http_status: res.status,
      source_url: url,
    };
  }),

  opencorporates: needsContract('opencorporates', 'Self-serve API is an internal-use licence. External distribution needs an Enterprise agreement.'),
  courtlistener: needsContract('courtlistener', 'Bulk data is public domain, but API tokens may not power a revenue-positive product without a commercial agreement.'),
  pacer: needsContract('pacer', 'Fee-exempt data may not be sold. Paid data has no clear resale grant. Get written guidance first.'),
  unicourt: blocked('unicourt', 'Terms forbid commercial resale or commercial redistribution of the services or materials.'),
  trellis: blocked('trellis', 'Terms forbid commercial resale or redistribution in any medium.'),
  casetext: blocked('casetext', 'Casetext was retired on 2025-04-01. No API and no data-licensing path.'),
  caSosUcc: needsReview('caSosUcc', 'CA SOS UCC and business bulk files are sold by the state; API terms and rate limits are unpublished.'),
  caVoterFile: blocked('caVoterFile', 'California law (Elec. Code 2194) forbids use of the voter file for sale or commercial purposes.'),
  shovels: needsContract('shovels', 'Self-serve terms are internal use only. Resale needs an Enterprise agreement.'),
  buildzoom: needsContract('buildzoom', 'Licence is internal-business-use only and non-sublicensable.'),
  accela: needsReview('accela', 'Permit access is approved agency by agency. No single national licence or price.'),
  dnb: needsContract('dnb', 'Terms forbid distributing or selling D&B data without prior written consent.'),
};
