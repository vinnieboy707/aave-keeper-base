'use strict';
// Caller location for vehicle and government open-data sources.

const { makeCaller, blocked, needsContract, UnavailableError } = require('../lib/client');

module.exports = {
  // NHTSA vPIC: free, no key, public information may be distributed or copied.
  nhtsaVpic: makeCaller('nhtsa-vpic', async ({ httpRequest }) => {
    const url = 'https://vpic.nhtsa.dot.gov/api/vehicles/DecodeVinValues/5YJ3E1EA7KF317775?format=json';
    const res = await httpRequest(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) {
      return { ok: false, code: `UPSTREAM_HTTP_${res.status}`, message: res.text.slice(0, 240), http_status: res.status, source_url: url };
    }
    const r = res.json && res.json.Results && res.json.Results[0];
    return {
      summary: `NHTSA vPIC VIN decode: ${r ? [r.ModelYear, r.Make, r.Model].filter(Boolean).join(' ') : 'no result'}`,
      data: r ? { Make: r.Make, Model: r.Model, ModelYear: r.ModelYear, BodyClass: r.BodyClass, FuelTypePrimary: r.FuelTypePrimary } : null,
      http_status: res.status,
      source_url: url,
    };
  }),

  // NHTSA recalls: free, no key. Policy bars bulk VIN lookups from other apps.
  nhtsaRecalls: makeCaller('nhtsa-recalls', async ({ httpRequest }) => {
    const url = 'https://api.nhtsa.gov/recalls/recallsByVehicle?make=toyota&model=camry&modelYear=2020';
    const res = await httpRequest(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) {
      return { ok: false, code: `UPSTREAM_HTTP_${res.status}`, message: res.text.slice(0, 240), http_status: res.status, source_url: url };
    }
    const j = res.json || {};
    return {
      summary: `NHTSA recalls read: ${j.Count || 0} recall(s) for 2020 Toyota Camry`,
      data: (j.results || []).slice(0, 2),
      http_status: res.status,
      source_url: url,
    };
  }),

  // BLS Public Data API v1: free, no key. End use is not controlled; cite the access date.
  bls: makeCaller('bls', async ({ httpRequest }) => {
    const url = 'https://api.bls.gov/publicAPI/v1/timeseries/data/';
    const res = await httpRequest(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ seriesid: ['CUUR0000SA0'], startyear: '2025', endyear: '2025' }),
    });
    if (!res.ok) {
      return { ok: false, code: `UPSTREAM_HTTP_${res.status}`, message: res.text.slice(0, 240), http_status: res.status, source_url: url };
    }
    const j = res.json || {};
    const series = j.Results && j.Results.series && j.Results.series[0];
    const latest = series && series.data && series.data[0];
    return {
      summary: `BLS CPI-U read: status ${j.status}, latest value ${latest ? latest.value : 'n/a'}`,
      data: { status: j.status, seriesID: series && series.seriesID, latest: latest || null },
      http_status: res.status,
      source_url: url,
    };
  }),

  // Census Bureau Data API: free key now required. No resale ban; no re-identification.
  census: makeCaller('census', async ({ getKey, httpRequest }) => {
    const key = getKey('CENSUS_API_KEY');
    const url = `https://api.census.gov/data/2023/acs/acs5?get=NAME&for=state:06&key=${encodeURIComponent(key)}`;
    const res = await httpRequest(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) {
      return { ok: false, code: `UPSTREAM_HTTP_${res.status}`, message: res.text.slice(0, 240), http_status: res.status, source_url: 'https://api.census.gov/data/2023/acs/acs5' };
    }
    return {
      summary: `Census ACS read: ${Array.isArray(res.json) && res.json[1] ? res.json[1][0] : 'row returned'}`,
      data: res.json,
      http_status: res.status,
      source_url: 'https://api.census.gov/data/2023/acs/acs5',
    };
  }),

  // Data.gov catalog API (GSA): free api.data.gov key.
  datagov: makeCaller('datagov', async ({ getKey, httpRequest }) => {
    const key = getKey('DATA_GOV_API_KEY');
    const url = `https://api.gsa.gov/technology/datagov/v4/datasets?q=property&X-Api-Key=${encodeURIComponent(key)}`;
    const res = await httpRequest(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) {
      return { ok: false, code: `UPSTREAM_HTTP_${res.status}`, message: res.text.slice(0, 240), http_status: res.status, source_url: 'https://api.gsa.gov/technology/datagov/v4/datasets' };
    }
    const j = res.json || {};
    const total = j.total !== undefined ? j.total : (j.hits || []).length;
    return {
      summary: `Data.gov catalog read: ${total} dataset match(es) for "property"`,
      data: (j.hits || j.results || []).slice(0, 2),
      http_status: res.status,
      source_url: 'https://api.gsa.gov/technology/datagov/v4/datasets',
    };
  }),

  // SAM.gov Entity Management API (public tier): free key.
  samGov: makeCaller('sam-gov', async ({ getKey, httpRequest }) => {
    const key = getKey('SAM_GOV_API_KEY');
    const url = `https://api.sam.gov/entity-information/v3/entities?api_key=${encodeURIComponent(key)}&legalBusinessName=Example&samRegistered=Yes`;
    const res = await httpRequest(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) {
      return { ok: false, code: `UPSTREAM_HTTP_${res.status}`, message: res.text.slice(0, 240), http_status: res.status, source_url: 'https://api.sam.gov/entity-information/v3/entities' };
    }
    const j = res.json || {};
    const total = j.totalRecords !== undefined ? j.totalRecords : (j.entityData || []).length;
    return {
      summary: `SAM.gov public entity read: ${total} record(s) matched`,
      data: (j.entityData || []).slice(0, 2),
      http_status: res.status,
      source_url: 'https://api.sam.gov/entity-information/v3/entities',
    };
  }),

  // EPA Envirofacts REST: free, no auth, public domain.
  epaEnvirofacts: makeCaller('epa-envirofacts', async ({ httpRequest }) => {
    const url = 'https://enviro.epa.gov/enviro/efservice/TRI_FACILITY/rows/1:2/JSON';
    const res = await httpRequest(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) {
      return { ok: false, code: `UPSTREAM_HTTP_${res.status}`, message: res.text.slice(0, 240), http_status: res.status, source_url: url };
    }
    const rows = Array.isArray(res.json) ? res.json : [];
    return {
      summary: `EPA Envirofacts read: ${rows.length} TRI facility row(s) returned`,
      data: rows.slice(0, 2),
      http_status: res.status,
      source_url: url,
    };
  }),

  // USAspending.gov API: free, no auth. Public domain with a D&B data carve-out.
  usaspending: makeCaller('usaspending', async ({ httpRequest }) => {
    const url = 'https://api.usaspending.gov/api/v2/references/toptier_agencies/?limit=1';
    const res = await httpRequest(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) {
      return { ok: false, code: `UPSTREAM_HTTP_${res.status}`, message: res.text.slice(0, 240), http_status: res.status, source_url: url };
    }
    const first = res.json && res.json.results && res.json.results[0];
    return {
      summary: `USAspending read: ${first ? first.agency_name : 'no agency returned'}`,
      data: first || null,
      http_status: res.status,
      source_url: url,
    };
  }),

  // FCC Area API: free, no key. Verified as HTTP 403 from this host on 2026-12-31.
  fccArea: makeCaller('fcc-area', async () => {
    throw new UnavailableError('FCC geo API returned HTTP 403 Access Denied from this host on 2026-12-31. Retry from another network.');
  }),

  nmvtis: needsContract('nmvtis', 'Only approved NMVTIS Data Providers may sell reports. Application $1,000 plus $30,000 interface cost.'),
  aamva: blocked('aamva', 'NMVTIS reports portal is for authorised users only and bars other uses of the content.'),
  vinaudit: needsContract('vinaudit', 'API terms forbid resale and white-label use unless you sign a reseller/partner agreement.'),
  carfax: blocked('carfax', 'B2B terms forbid selling, transferring or exploiting the content without a partner contract.'),
  autocheck: blocked('autocheck', 'Consumer reports are non-commercial. A commercial agreement bars resale.'),
  fred: blocked('fred', 'FRED terms forbid caching, archiving, third-party supply and database incorporation of content.'),
  googlePlaces: blocked('googlePlaces', 'Google Maps Platform terms forbid pre-fetching, storing, indexing, resharing or rehosting Places content.'),
  zillow: needsContract('zillow', 'API access is approval-only. Licensees may display data to consumers for free; resale is not granted.'),
  redfin: blocked('redfin', 'No public API. Terms forbid scraping, redistribution, sale and sublicensing.'),
};
