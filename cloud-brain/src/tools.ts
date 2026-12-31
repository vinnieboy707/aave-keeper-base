// PURPOSE: MCP tool registry for the brain. Every tool returns JSON with source and.
/**
 * MCP tool registry for the brain. Every tool returns JSON with source and
 * readAt. Refusals carry a code and a loud message.
 */
import { sendNtfy } from './alerts.js';
import type { BrainEngine, StatusView } from './brain.js';
import { assertPatchAllowed, draftPatch, parseDraftFiles } from './gemini.js';
import { dispatchWorkflow, githubRepo, readRepoFile } from './github.js';
import { BrainRefusal } from './memory.js';
import { redactText } from './redact.js';
import { readMoneyStatus } from './watch.js';
import type { Env, FixRecord } from './types.js';

export interface ToolDef {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export function listTools(): ToolDef[] {
  return [
    { name: 'brain_status', description: 'Full brain status: predictions, shadow profit, fixes, rate-limit state, memory sync.', inputSchema: { type: 'object', properties: {} } },
    { name: 'read_repo_file', description: 'Read one file from the configured GitHub repo.', inputSchema: { type: 'object', properties: { path: { type: 'string' }, ref: { type: 'string' } }, required: ['path'] } },
    { name: 'read_money_status', description: 'Read-only status of queue, intents, fees and council tables. Never writes them.', inputSchema: { type: 'object', properties: {} } },
    { name: 'draft_patch', description: 'Rate-limit fallback writer: draft a patch through the shared model client in the fixed order OpenRouter, Groq, Gemini, Cloudflare over OpenAI-compatible endpoints. The keyless Pollinations provider is never used for code edits. Refuses loudly when no fallback model key is set.', inputSchema: { type: 'object', properties: { prompt: { type: 'string' }, logs: { type: 'string' }, files: { type: 'object' } }, required: ['prompt'] } },
    { name: 'self_heal', description: 'Dispatch the self-healing workflow: reproduce red check, patch, prove green, commit branch, report hash.', inputSchema: { type: 'object', properties: { check: { type: 'string' }, prompt: { type: 'string' }, files: { type: 'array', items: { type: 'string' } }, branch: { type: 'string' } }, required: ['check', 'prompt'] } },
    { name: 'run_checks', description: 'Dispatch the verify workflow on GitHub Actions.', inputSchema: { type: 'object', properties: { ref: { type: 'string' } } } },
    { name: 'foresight_tick', description: 'Run one foresight tick now: read the 95-account watch, predict crossings, score predictions, log missed profit.', inputSchema: { type: 'object', properties: { alert: { type: 'boolean' } } } },
    { name: 'ingest_watch', description: 'Ingest a watch snapshot supplied by the caller (same shape as the watch read).', inputSchema: { type: 'object', properties: { snapshot: { type: 'object' } }, required: ['snapshot'] } },
    { name: 'record_fix', description: 'Record a completed self-heal fix (branch, commit hash, check, summary).', inputSchema: { type: 'object', properties: { repo: { type: 'string' }, branch: { type: 'string' }, commit: { type: 'string' }, check: { type: 'string' }, summary: { type: 'string' } }, required: ['branch', 'commit', 'check', 'summary'] } },
    { name: 'remember', description: 'Write one de-duplicated row to shared memory (decision, prediction, outcome, lesson).', inputSchema: { type: 'object', properties: { kind: { type: 'string', enum: ['decision', 'prediction', 'outcome', 'lesson'] }, payload: {} }, required: ['kind', 'payload'] } },
    { name: 'memory_list', description: 'List local shared-memory rows.', inputSchema: { type: 'object', properties: { kind: { type: 'string' }, limit: { type: 'number' } } } },
    { name: 'send_alert', description: 'Send an ntfy alert to the chenzo-keeper topic.', inputSchema: { type: 'object', properties: { title: { type: 'string' }, message: { type: 'string' }, priority: { type: 'number' } }, required: ['title', 'message'] } },
  ];
}

export interface ToolContext {
  engine: BrainEngine;
  env: Env;
  fetchImpl?: typeof fetch;
  now?: () => Date;
}

export async function callTool(name: string, args: Record<string, unknown>, ctx: ToolContext): Promise<unknown> {
  const now = ctx.now ?? (() => new Date());
  const fetchImpl = ctx.fetchImpl ?? fetch;
  const readAt = now().toISOString();

  switch (name) {
    case 'brain_status':
      return summarize(await ctx.engine.statusView());

    case 'read_repo_file': {
      const path = String(args.path ?? '');
      if (path === '') throw refusal('BAD_ARGS', 'REFUSED: path is required');
      return readRepoFile(ctx.env, { path, ref: typeof args.ref === 'string' ? args.ref : undefined }, fetchImpl, now);
    }

    case 'read_money_status':
      return readMoneyStatus(ctx.env, fetchImpl, now);

    case 'draft_patch': {
      const prompt = String(args.prompt ?? '');
      if (prompt.trim() === '') throw refusal('BAD_ARGS', 'REFUSED: prompt is required');
      try {
        const draft = await draftPatch(
          ctx.env,
          {
            prompt,
            logs: typeof args.logs === 'string' ? args.logs : undefined,
            files: (args.files as Record<string, string> | undefined) ?? undefined,
          },
          fetchImpl,
          now,
        );
        const files = parseDraftFiles(draft.text);
        assertPatchAllowed(files);
        await ctx.engine.setRateLimit({ status: 'fallback', provider: draft.provider, message: 'draft written by fallback model', source: draft.source, readAt: draft.readAt });
        return { ok: true, provider: draft.provider, model: draft.model, files, text: draft.text, source: draft.source, readAt: draft.readAt };
      } catch (err) {
        await ctx.engine.setRateLimit({ status: 'refused', provider: null, message: redactText(err instanceof Error ? err.message : String(err), ctx.env), source: 'gemini', readAt });
        throw err;
      }
    }

    case 'self_heal': {
      const check = String(args.check ?? '');
      const prompt = String(args.prompt ?? '');
      if (check === '' || prompt === '') throw refusal('BAD_ARGS', 'REFUSED: check and prompt are required');
      const result = await dispatchWorkflow(
        ctx.env,
        {
          workflow: 'self-heal.yml',
          inputs: {
            check,
            prompt,
            files: JSON.stringify(Array.isArray(args.files) ? args.files : []),
            branch: typeof args.branch === 'string' ? args.branch : `brain/fix-${Date.parse(readAt)}`,
          },
        },
        fetchImpl,
        now,
      );
      return { ...result, note: 'Workflow reproduces the red check, drafts a patch, proves red then green, pushes a branch and reports the hash.' };
    }

    case 'run_checks': {
      const result = await dispatchWorkflow(ctx.env, { workflow: 'verify.yml', ref: typeof args.ref === 'string' ? args.ref : 'main' }, fetchImpl, now);
      return result;
    }

    case 'foresight_tick': {
      const tick = await ctx.engine.tick({ alert: args.alert !== false });
      return {
        ok: tick.received.ok,
        read: tick.received,
        summary: tick.summary,
        failures: tick.failures,
        source: tick.received.source,
        readAt,
      };
    }

    case 'ingest_watch': {
      const snapshot = args.snapshot as Record<string, unknown>;
      if (typeof snapshot !== 'object' || snapshot === null) throw refusal('BAD_ARGS', 'REFUSED: snapshot object is required');
      const { normalizeSnapshot } = await import('./watch.js');
      const normalized = normalizeSnapshot(snapshot, 'mcp:ingest_watch', now, ctx.env);
      if (!normalized.ok) return normalized;
      const summary = await ctx.engine.ingestSnapshot(normalized.data);
      return { ok: true, summary, source: normalized.source, readAt };
    }

    case 'record_fix': {
      const branch = String(args.branch ?? '');
      const commit = String(args.commit ?? '');
      const check = String(args.check ?? '');
      const summary = String(args.summary ?? '');
      if (!branch || !commit || !check || !summary) throw refusal('BAD_ARGS', 'REFUSED: branch, commit, check and summary are required');
      const fix: FixRecord = {
        id: `fix:${commit}:${branch}`,
        at: readAt,
        repo: typeof args.repo === 'string' ? args.repo : githubRepo(ctx.env),
        branch,
        commit,
        check,
        summary,
        source: 'mcp:record_fix',
        readAt,
      };
      await ctx.engine.recordFix(fix);
      return { ok: true, fix };
    }

    case 'remember': {
      const kind = String(args.kind ?? '');
      if (!['decision', 'prediction', 'outcome', 'lesson'].includes(kind)) throw refusal('BAD_ARGS', 'REFUSED: kind must be decision, prediction, outcome or lesson');
      const result = await ctx.engine.remember(kind as 'decision' | 'prediction' | 'outcome' | 'lesson', args.payload);
      return { ...result, source: 'brain_memory', readAt };
    }

    case 'memory_list': {
      const kind = typeof args.kind === 'string' ? (args.kind as 'decision' | 'prediction' | 'outcome' | 'lesson') : undefined;
      const limit = typeof args.limit === 'number' && Number.isFinite(args.limit) ? Math.max(1, Math.min(500, args.limit)) : 50;
      const rows = await ctx.engine.listMemory(kind, limit);
      return { ok: true, count: rows.length, rows, source: 'brain_memory', readAt };
    }

    case 'send_alert': {
      const title = String(args.title ?? '');
      const message = String(args.message ?? '');
      if (!title || !message) throw refusal('BAD_ARGS', 'REFUSED: title and message are required');
      const priority = typeof args.priority === 'number' && args.priority >= 1 && args.priority <= 5 ? (args.priority as 1 | 2 | 3 | 4 | 5) : 3;
      return sendNtfy(ctx.env, { title, message, priority }, fetchImpl, now);
    }

    default:
      throw refusal('UNKNOWN_TOOL', `REFUSED: unknown tool "${name}".`);
  }
}

export function summarize(view: StatusView): Record<string, unknown> {
  return {
    readAt: view.readAt,
    source: view.state.lastSnapshot?.source ?? view.state.lastSnapshotResult?.source ?? 'none',
    lastWatch: view.state.lastSnapshotResult ? (view.state.lastSnapshotResult.ok ? { ok: true, accounts: view.state.lastSnapshotResult.data.accounts.length, source: view.state.lastSnapshotResult.source, readAt: view.state.lastSnapshotResult.readAt } : { ok: false, status: 'FAILED', error: view.state.lastSnapshotResult.error, source: view.state.lastSnapshotResult.source, readAt: view.state.lastSnapshotResult.readAt }) : { ok: false, status: 'FAILED', error: 'no watch read yet', source: 'none', readAt: view.readAt },
    predictions: view.predictionStats,
    shadow: {
      entries: view.state.shadow.length,
      missedTotalUsd: view.shadowTotalUsd,
      ranked: view.rankedShadow.slice(0, 10),
      now: view.shadowNow,
      defaults: view.defaults,
    },
    fixes: view.state.fixes,
    rateLimit: view.state.rateLimit,
    moneyStatus: view.state.moneyStatus,
    lastTick: view.state.lastTick,
    memorySync: view.state.memorySync,
    cron: view.cron,
  };
}

function refusal(code: string, message: string): BrainRefusal {
  return new BrainRefusal(400, code, message);
}
