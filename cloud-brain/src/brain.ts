// PURPOSE: Brain engine: Durable Object state + shared memory + cron work.
/**
 * Brain engine: Durable Object state + shared memory + cron work.
 */
import { sendNtfy, type AlertResult } from './alerts.js';
import { lastCronRun, type CronRunResult } from './cron.js';
import { applyForesight, predictionStats, type PredictionStats } from './foresight.js';
import { lastHeartbeatCheck, lastRelayCheck, type KeeperHeartbeatCheck, type RelayCheck } from './heartbeat.js';
import { createSupabaseMemory, LocalMemory, supabaseKey } from './memory.js';
import { redactText, redactValue } from './redact.js';
import { detectMissedProfit, mergeShadow, rankShadow, shadowForSnapshot, shadowTotalUsd, type ShadowComputation } from './shadow.js';
import type { BrainState, Env, FixRecord, MemoryRow, MoneyStatus, Prediction, ReadResult, ShadowEntry, Storage, WatchSnapshot } from './types.js';
import { readMoneyStatus, readWatchSnapshot, shadowDefaults } from './watch.js';

export const STATE_KEY = 'state';

export function defaultState(): BrainState {
  const at = new Date(0).toISOString();
  return {
    lastSnapshot: null,
    lastSnapshotResult: null,
    predictions: [],
    shadow: [],
    fixes: [],
    rateLimit: {
      status: 'ok',
      provider: null,
      message: 'no fallback used yet',
      source: 'brain',
      readAt: at,
    },
    moneyStatus: null,
    lastTick: null,
    memorySync: { ok: true, message: 'no memory write attempted yet', at },
  };
}

export interface TickSummary {
  at: string;
  predictionsMade: number;
  scored: number;
  missed: number;
  read: ReadResult<WatchSnapshot>;
}

export class BrainEngine {
  private readonly localMemory: LocalMemory;

  constructor(
    private readonly storage: Storage,
    private readonly env: Env,
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly now: () => Date = () => new Date(),
  ) {
    this.localMemory = new LocalMemory(storage);
  }

  async load(): Promise<BrainState> {
    const stored = (await this.storage.get<BrainState>(STATE_KEY)) ?? {};
    return redactValue({ ...defaultState(), ...stored }, this.env);
  }

  async save(state: BrainState): Promise<void> {
    await this.storage.put(STATE_KEY, redactValue(state, this.env));
  }

  private async mirrorMemory(kind: MemoryRow['kind'], payload: unknown): Promise<void> {
    const state = await this.load();
    const safePayload = redactValue(payload, this.env);
    const local = await this.localMemory.write(kind, safePayload);
    const client = createSupabaseMemory(this.env, { fetchImpl: this.fetchImpl });
    let sync = { ok: true, message: `local memory ${local.status}; shared memory skipped (no key)`, at: this.now().toISOString() };
    if (supabaseKey(this.env)) {
      const remote = await client.write({ kind, payload: safePayload, dedupeKey: local.dedupeKey });
      sync = {
        ok: remote.ok,
        message: remote.ok ? `shared memory ${remote.status}` : remote.error ?? 'FAILED',
        at: this.now().toISOString(),
      };
    } else {
      sync = {
        ok: false,
        message: 'FAILED: SUPABASE_SERVICE_ROLE_KEY is not configured. Accepted names: SUPABASE_SECRET_KEY, SERVICE_ROLE_KEY, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_SERVICE_KEY, SUPABASE_KEY; row kept locally, not shared.',
        at: this.now().toISOString(),
      };
    }
    state.memorySync = sync;
    await this.save(state);
  }

  /** Apply a watch snapshot: score old predictions, make new ones, log missed profit. */
  async ingestSnapshot(snapshot: WatchSnapshot): Promise<TickSummary> {
    const state = await this.load();
    const previous = state.lastSnapshot;
    const foresight = applyForesight(state.predictions, previous, snapshot);
    const defaults = shadowDefaults(this.env);
    const missed = detectMissedProfit(previous, snapshot, defaults);
    const shadow = mergeShadow(state.shadow, missed.entries);

    const newPredictions = foresight.predictions.slice(-foresight.made);
    const scoredIds = new Set(foresight.predictions.filter((p) => p.status !== 'open').map((p) => p.id));

    state.predictions = foresight.predictions;
    state.shadow = shadow;
    state.lastSnapshot = snapshot;
    state.lastSnapshotResult = { ok: true, data: snapshot, source: snapshot.source, readAt: snapshot.readAt };
    await this.save(state);

    // Mirror predictions and outcomes to the shared memory table (de-duplicated).
    for (const p of newPredictions) {
      await this.mirrorMemory('prediction', p);
    }
    for (const p of state.predictions.filter((x) => scoredIds.has(x.id))) {
      await this.mirrorMemory('outcome', { prediction: p.id, address: p.address, status: p.status, actualCrossAt: p.actualCrossAt ?? null, errorMinutes: p.errorMinutes ?? null, readAt: p.scoredAt ?? snapshot.readAt, source: snapshot.source });
    }
    for (const entry of missed.entries) {
      await this.mirrorMemory('decision', { type: 'missed_profit', ...entry });
    }
    for (const failure of missed.failures) {
      await this.mirrorMemory('lesson', { type: 'missed_profit_failed', ...failure, source: snapshot.source, readAt: snapshot.readAt });
    }

    const summary: TickSummary = {
      at: this.now().toISOString(),
      predictionsMade: foresight.made,
      scored: foresight.scored,
      missed: missed.entries.length,
      read: { ok: true, data: snapshot, source: snapshot.source, readAt: snapshot.readAt },
    };
    const stateAfter = await this.load();
    stateAfter.lastTick = { ok: true, data: { at: summary.at, predictionsMade: summary.predictionsMade, scored: summary.scored, missed: summary.missed }, source: snapshot.source, readAt: snapshot.readAt };
    await this.save(stateAfter);
    return summary;
  }

  /** Cron tick: read watch snapshot, ingest, read money status, alert on misses/failures. */
  async tick(options: { alert?: boolean } = {}): Promise<{ summary: TickSummary | null; failures: string[]; received: ReadResult<WatchSnapshot> }> {
    const at = this.now().toISOString();
    const received = await readWatchSnapshot(this.env, this.fetchImpl, this.now);
    const state = await this.load();
    state.moneyStatus = await readMoneyStatus(this.env, this.fetchImpl, this.now);
    const failures: string[] = [];

    if (!received.ok) {
      state.lastSnapshotResult = received;
      state.lastTick = { ok: false, status: 'FAILED', error: received.error, source: received.source, readAt: at };
      await this.save(state);
      await this.mirrorMemory('lesson', { type: 'watch_read_failed', error: received.error, source: received.source, readAt: received.readAt });
      failures.push(received.error);
      if (options.alert !== false) {
        const alert = await sendNtfy(this.env, { title: 'Honeycomb Brain: watch read FAILED', message: redactText(`${received.error}\nSource: ${received.source}\nRead at: ${received.readAt}`, this.env), priority: 4, tags: 'warning' }, this.fetchImpl, this.now);
        if (!alert.ok) failures.push(alert.message);
      }
      return { summary: null, failures: failures.map((f) => redactText(f, this.env)), received };
    }

    const before = state.shadow.length;
    const summary = await this.ingestSnapshot(received.data);
    const after = await this.load();
    const newMissed = after.shadow.slice(before);

    if (options.alert !== false && newMissed.length > 0) {
      const lines = rankShadow(newMissed).map((e) => `${e.address}: missed $${e.netUsd.toFixed(2)} (${e.reason}) at health ${e.health.toFixed(3)}`);
      const alert: AlertResult = await sendNtfy(this.env, { title: 'Honeycomb Brain: missed profit logged', message: redactText(`${lines.join('\n')}\nSource: ${received.data.source}\nRead at: ${received.data.readAt}`, this.env), priority: 4, tags: 'money_with_wings' }, this.fetchImpl, this.now);
      if (!alert.ok) failures.push(alert.message);
    }
    // Mirror the money read status so the page shows FAILED when the key is missing.
    for (const [name, result] of Object.entries(state.moneyStatus ?? after.moneyStatus ?? {})) {
      if (result && typeof result === 'object' && 'ok' in result && result.ok === false) {
        failures.push(redactText(`${name}: ${(result as { error: string }).error}`, this.env));
      }
    }
    return { summary, failures: failures.map((f) => redactText(f, this.env)), received };
  }

  async listMemory(kind?: MemoryRow['kind'], limit = 50): Promise<MemoryRow[]> {
    const rows = await this.localMemory.list();
    const filtered = kind ? rows.filter((r) => r.kind === kind) : rows;
    return filtered.slice(-limit);
  }

  async remember(kind: MemoryRow['kind'], payload: unknown): Promise<{ ok: boolean; dedupeKey?: string; status: string; message: string }> {
    await this.mirrorMemory(kind, payload);
    const state = await this.load();
    const rows = await this.localMemory.list();
    const payloadKey = kind;
    void payloadKey;
    return {
      ok: state.memorySync.ok,
      status: state.memorySync.message,
      message: state.memorySync.ok ? 'stored' : state.memorySync.message,
    };
  }

  async recordFix(fix: FixRecord): Promise<void> {
    const state = await this.load();
    if (!state.fixes.some((f) => f.commit === fix.commit && f.branch === fix.branch)) {
      state.fixes.push(fix);
      state.fixes = state.fixes.slice(-50);
      await this.save(state);
      await this.mirrorMemory('decision', { type: 'fix', ...fix });
    }
  }

  async setRateLimit(status: BrainState['rateLimit']): Promise<void> {
    const state = await this.load();
    state.rateLimit = status;
    await this.save(state);
    await this.mirrorMemory('decision', { type: 'rate_limit_fallback', ...status });
  }

  async statusView(): Promise<StatusView> {
    const state = await this.load();
    const readAt = this.now().toISOString();
    const defaults = shadowDefaults(this.env);
    const source = state.lastSnapshot?.source ?? state.lastSnapshotResult?.source ?? 'none';
    const shadowRows = state.lastSnapshot
      ? shadowForSnapshot(state.lastSnapshot, defaults).rows
      : [];
    const stats: PredictionStats = predictionStats(state.predictions, source, readAt);
    const [lastRun, heartbeatCheck, relayCheck] = await Promise.all([
      lastCronRun(this.storage),
      lastHeartbeatCheck(this.storage),
      lastRelayCheck(this.storage),
    ]);
    return {
      readAt,
      state,
      cron: { lastRun, heartbeatCheck, relayCheck },
      predictionStats: stats,
      shadowNow: shadowRows as Array<ShadowComputation | { address: string; health: number; status: 'FAILED'; error: string }>,
      shadowTotalUsd: shadowTotalUsd(state.shadow),
      rankedShadow: rankShadow(state.shadow),
      defaults,
    };
  }
}

export interface StatusView {
  readAt: string;
  state: BrainState;
  cron: { lastRun: CronRunResult | null; heartbeatCheck: KeeperHeartbeatCheck | null; relayCheck: RelayCheck | null };
  predictionStats: PredictionStats;
  shadowNow: Array<ShadowComputation | { address: string; health: number; status: 'FAILED'; error: string }>;
  shadowTotalUsd: number;
  rankedShadow: ShadowEntry[];
  defaults: { gasUsd: number; flipCostUsd: number; bonusBps: number };
}

export type { Prediction, MoneyStatus };
