'use strict';
// Caller location for accounts Chenzo already holds or has connected.

const { makeCaller, keyOnly, keyPresent, KeyMissingError, httpRequest } = require('../lib/client');

module.exports = {
  // Etherscan v2 API: key held in environment. Read the latest Ethereum block number.
  etherscan: makeCaller('etherscan', async ({ getKey, httpRequest }) => {
    const key = getKey('ETHERSCAN_API_KEY');
    const url = `https://api.etherscan.io/v2/api?chainid=1&module=proxy&action=eth_blockNumber&apikey=${encodeURIComponent(key)}`;
    const res = await httpRequest(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) {
      return { ok: false, code: `UPSTREAM_HTTP_${res.status}`, message: res.text.slice(0, 240), http_status: res.status, source_url: 'https://api.etherscan.io/v2/api' };
    }
    const j = res.json || {};
    const hex = j.result;
    const block = typeof hex === 'string' && hex.startsWith('0x') ? parseInt(hex, 16) : null;
    return {
      summary: `Etherscan Ethereum block read: ${block !== null ? block : JSON.stringify(j).slice(0, 120)}`,
      data: { jsonrpc: j.jsonrpc, blockNumber: block, result: hex },
      http_status: res.status,
      source_url: 'https://api.etherscan.io/v2/api?chainid=1&module=proxy&action=eth_blockNumber',
    };
  }),

  // Supabase: service key + URL held in environment. Read the REST schema document.
  supabase: makeCaller('supabase', async ({ getKey, httpRequest }) => {
    const key = getKey('SUPABASE_SERVICE_PRIVATE');
    const base = getKey('SUPABASE_URL').replace(/\/+$/, '');
    const url = `${base}/rest/v1/`;
    const res = await httpRequest(url, { headers: { apikey: key, Authorization: `Bearer ${key}`, Accept: 'application/json' } });
    if (!res.ok) {
      return { ok: false, code: `UPSTREAM_HTTP_${res.status}`, message: res.text.slice(0, 240), http_status: res.status, source_url: 'Supabase REST root' };
    }
    const info = (res.json && res.json.info) || {};
    const tables = res.json && res.json.definitions ? Object.keys(res.json.definitions) : [];
    return {
      summary: `Supabase REST read: schema "${info.title || 'unknown'}" v${info.version || '?'}, ${tables.length} table(s)`,
      data: { title: info.title, version: info.version, tables: tables.slice(0, 20) },
      http_status: res.status,
      source_url: 'Supabase REST root /rest/v1/',
    };
  }),

  // Accounts connected in the Freebuff account, but no key in this workspace's environment.
  gemini: keyOnly('gemini', 'GEMINI_API_KEY'),
  alchemy: keyOnly('alchemy', 'ALCHEMY_API_KEY'),
  googleSuper: keyOnly('google-super', 'GOOGLE_SUPER_API_KEY'),
  rapidapi: keyOnly('rapidapi', 'RAPIDAPI_KEY'),
};
