// PURPOSE: Minimal MCP JSON-RPC over HTTP (POST /mcp).
/**
 * Minimal MCP JSON-RPC over HTTP (POST /mcp).
 * Supports initialize, notifications/initialized, ping, tools/list, tools/call.
 */
import { callTool, listTools, type ToolContext } from './tools.js';
import { BrainRefusal } from './memory.js';
import { redactText } from './redact.js';

export const PROTOCOL_VERSION = '2025-03-26';
export const SERVER_INFO = { name: 'honeycomb-cloud-brain', version: '1.0.0' };

interface RpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

function rpcResult(id: string | number | null | undefined, result: unknown): Record<string, unknown> {
  return { jsonrpc: '2.0', id: id ?? null, result };
}

function rpcError(id: string | number | null | undefined, code: number, message: string): Record<string, unknown> {
  return { jsonrpc: '2.0', id: id ?? null, error: { code, message } };
}

/** Handle one JSON-RPC message. Returns null for notifications (no body). */
export async function processRpcMessage(message: RpcRequest, ctx: ToolContext): Promise<Record<string, unknown> | null> {
  const { id, method, params } = message;
  if (!method) return rpcError(id, -32600, 'REFUSED: invalid request, method is required');
  // Notifications have no id and expect no response body.
  if (id === undefined && method.startsWith('notifications/')) return null;

  if (method === 'initialize') {
    return rpcResult(id, {
      protocolVersion: (params?.protocolVersion as string | undefined) ?? PROTOCOL_VERSION,
      capabilities: { tools: { listChanged: false } },
      serverInfo: SERVER_INFO,
    });
  }
  if (method === 'ping') return rpcResult(id, {});
  if (method === 'tools/list') return rpcResult(id, { tools: listTools() });
  if (method === 'tools/call') {
    const name = typeof params?.name === 'string' ? params.name : '';
    const args = (params?.arguments as Record<string, unknown> | undefined) ?? {};
    if (!name) return rpcError(id, -32602, 'REFUSED: tools/call requires params.name');
    try {
      const value = await callTool(name, args, ctx);
      return rpcResult(id, { content: [{ type: 'text', text: JSON.stringify(value) }], structuredContent: value });
    } catch (err) {
      const code = err instanceof BrainRefusal ? err.code : 'TOOL_FAILED';
      const text = redactText(err instanceof Error ? err.message : String(err), ctx.env);
      return rpcResult(id, { isError: true, content: [{ type: 'text', text: `REFUSED(${code}): ${text}` }] });
    }
  }
  return rpcError(id, -32601, `REFUSED: unknown method "${method}"`);
}

export async function handleMcp(request: Request, ctx: ToolContext): Promise<Response> {
  if (request.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'METHOD_NOT_ALLOWED', message: 'REFUSED: /mcp accepts POST only (JSON-RPC 2.0).' }), {
      status: 405,
      headers: { 'Content-Type': 'application/json', Allow: 'POST' },
    });
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return new Response(JSON.stringify(rpcError(null, -32700, 'REFUSED: invalid JSON body')), { status: 400, headers: { 'Content-Type': 'application/json' } });
  }

  if (Array.isArray(body)) {
    const responses: Record<string, unknown>[] = [];
    for (const item of body) {
      const r = await processRpcMessage(item as RpcRequest, ctx);
      if (r) responses.push(r);
    }
    if (responses.length === 0) return new Response(null, { status: 202 });
    return new Response(JSON.stringify(responses), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }

  const response = await processRpcMessage(body as RpcRequest, ctx);
  if (response === null) return new Response(null, { status: 202 });
  return new Response(JSON.stringify(response), { status: 200, headers: { 'Content-Type': 'application/json' } });
}
