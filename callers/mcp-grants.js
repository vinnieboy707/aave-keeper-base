'use strict';
// Caller location for the two free grant-discovery MCP servers.
// Both are public JSON-RPC over HTTP, read-only, and need no key.

const { makeCaller } = require('../lib/client');

async function mcpSearch(httpRequest, endpoint, args) {
  const headers = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
  };

  const init = await httpRequest(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-03-26',
        capabilities: {},
        clientInfo: { name: 'data-api-catalog', version: '1.0' },
      },
    }),
  });
  if (!init.ok) {
    return {
      ok: false,
      code: `UPSTREAM_HTTP_${init.status}`,
      message: init.text.slice(0, 240),
      http_status: init.status,
      source_url: endpoint,
    };
  }

  const res = await httpRequest(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: { name: 'search_grants', arguments: args },
    }),
  });
  if (!res.ok) {
    return {
      ok: false,
      code: `UPSTREAM_HTTP_${res.status}`,
      message: res.text.slice(0, 240),
      http_status: res.status,
      source_url: endpoint,
    };
  }

  const j = res.json || {};
  const content = (j.result && j.result.content) || [];
  const texts = content.map((c) => (c && c.text) || '');
  const text = texts[0] || '';
  let parsed = null;
  for (const t of texts) {
    try {
      const p = JSON.parse(t);
      if (p && (Array.isArray(p.results) || typeof p.count === 'number')) { parsed = p; break; }
    } catch (err) { /* not JSON */ }
  }
  const isError = !!(j.result && j.result.isError);
  const count = parsed && typeof parsed.count === 'number'
    ? parsed.count
    : (parsed && Array.isArray(parsed.results) ? parsed.results.length : null);
  return {
    ok: !isError,
    code: isError ? 'UPSTREAM_ERROR' : 'OK',
    summary: isError
      ? `Grant search error: ${(text || '').slice(0, 160)}`
      : `Grant search returned ${count === null ? 'an unknown number of' : count} record(s).`,
    message: isError ? (text || '').slice(0, 240) : '',
    data: parsed,
    http_status: res.status,
    source_url: endpoint,
  };
}

module.exports = {
  // GrantSonar MCP: free, no key, 200 calls a day.
  grantsonarSearch: makeCaller('grantsonar-mcp', ({ httpRequest }) => mcpSearch(
    httpRequest,
    'https://grantsonar.com/api/mcp',
    { query: 'small business technology startup', limit: 5 },
  )),

  // GrantSights MCP: free, no account, 60 requests a minute. Keep credit and links; no bulk copying.
  grantsightsSearch: makeCaller('grantsights-mcp', ({ httpRequest }) => mcpSearch(
    httpRequest,
    'https://mcp.grantsights.com/mcp',
    { query: 'small business technology startup', state: 'CA', limit: 5 },
  )),
};
