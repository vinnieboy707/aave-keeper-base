'use strict';
// Caller location for property, deed, parcel and recorder sources.
// Rule: free public records first; paid APIs only for deed history on vetted leads.

const { makeCaller, blocked, needsContract, needsReview } = require('../lib/client');

module.exports = {
  // RentCast is the only self-serve property API whose licence allows resale.
  rentcast: makeCaller('rentcast', async ({ getKey, httpRequest }) => {
    const key = getKey('RENTCAST_API_KEY');
    const url = 'https://api.rentcast.io/v1/properties?limit=1';
    const res = await httpRequest(url, { headers: { 'X-Api-Key': key, Accept: 'application/json' } });
    if (!res.ok) {
      return { ok: false, code: `UPSTREAM_HTTP_${res.status}`, message: res.text.slice(0, 240), http_status: res.status, source_url: url };
    }
    const rows = Array.isArray(res.json) ? res.json : [];
    return {
      summary: `RentCast property read: ${rows.length} record(s) returned`,
      data: rows.slice(0, 2),
      http_status: res.status,
      source_url: url,
    };
  }),

  // HUD USER API: free token, FMR data. Allowed with the HUD non-endorsement notice.
  hud: makeCaller('hud', async ({ getKey, httpRequest }) => {
    const key = getKey('HUD_API_TOKEN');
    const url = 'https://huduser.gov/hudapi/public/fmr/states';
    const res = await httpRequest(url, { headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' } });
    if (!res.ok) {
      return { ok: false, code: `UPSTREAM_HTTP_${res.status}`, message: res.text.slice(0, 240), http_status: res.status, source_url: url };
    }
    const rows = Array.isArray(res.json) ? res.json : (res.json && res.json.data) || [];
    return { summary: `HUD FMR states read: ${rows.length} row(s) returned`, data: rows.slice(0, 3), http_status: res.status, source_url: url };
  }),

  attom: needsContract('attom', 'Default terms are evaluation only and forbid resale. Redistribution needs a signed Distribution Partner / bulk licence.'),
  regrid: needsContract('regrid', 'Embedding parcel data in your app is allowed. Reselling raw data or bulk downloads is forbidden without an enterprise licence.'),
  reportall: needsContract('reportall', 'Terms forbid resale. Reseller licences exist but must be negotiated in writing.'),
  propertyradar: blocked('propertyradar', 'User agreement: "You can\'t resell, relicense, or redistribute it." API is for end users only.'),
  corelogic: needsContract('corelogic', 'Store terms forbid resale and derivative databases. Redistribution needs a signed CoreLogic licence.'),
  datatree: blocked('datatree', 'DataTree EULA forbids resale, relicensing, redistribution and AI use.'),
  ice: needsContract('ice', 'ICE sells data licensing for value-added solutions. Terms, price and limits are contract-only.'),
  lightbox: blocked('lightbox', 'Trial terms allow no commercial use. MSA forbids reselling or sublicensing the API or data.'),
  housecanary: blocked('housecanary', 'Product terms forbid resale, relicensing and redistribution of underlying data.'),
  estated: blocked('estated', 'Estated is now part of ATTOM. Legacy terms no longer apply to new customers.'),
  realtyapi: needsReview('realtyapi', 'Listing data aggregated from other platforms. Resale rights are unverified and upstream terms may apply.'),
  smarty: blocked('smarty', 'Subscription terms limit use to internal business purposes and forbid resale or redistribution.'),
  melissa: needsContract('melissa', 'Terms forbid resale unless you hold a Duplication License Add-On or a signed enterprise agreement.'),
  laRecorder: blocked('laRecorder', 'LA Registrar-Recorder gives no online access to real estate records or indexes. No API.'),
  sdRecorder: needsReview('sdRecorder', 'Free San Diego recorder index search and parcel GIS. No express redistribution licence found.'),
  santaClaraRecorder: needsContract('santaClaraRecorder', 'Recorder index data is sold by subscription. Ask the Clerk-Recorder Business Division for terms and price.'),
};
