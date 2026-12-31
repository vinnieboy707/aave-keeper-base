// PURPOSE: Every simple cycle in the swap graph, up to a hop cap.
/**
 * Every simple cycle in the swap graph, up to a hop cap.
 *
 * A cycle is a route that starts and ends in the same token — the shape of an
 * atomic arbitrage. The graph is directed and multi-edged (pools at different fee
 * tiers connect the same two tokens), so the same token pair can appear several
 * times in a cycle under different pools, which is exactly what makes fee-tier
 * crossings worth scanning.
 *
 * Rotations of one cycle are deduplicated; the reverse direction is not, because
 * it is a different trade through different pools.
 */
export interface Edge<T = unknown> {
  from: string;
  to: string;
  /** Stable identity of the pool, for reporting. */
  pool: string;
  /** Fee in millionths. */
  feePips: number;
  meta?: T;
}

export function enumerateCycles<T>(edges: readonly Edge<T>[], maxHops: number, limit = 2_000_000): Edge<T>[][] {
  if (maxHops < 2) return [];
  const out = new Map<string, Edge<T>[]>();
  const byFrom = new Map<string, Edge<T>[]>();
  for (const edge of edges) {
    const list = byFrom.get(edge.from) ?? [];
    list.push(edge);
    byFrom.set(edge.from, list);
  }
  const starts = [...byFrom.keys()].sort();

  let visited = 0;
  for (const start of starts) {
    const path: Edge<T>[] = [];
    const seen = new Set<string>([start]);

    const walk = (token: string): void => {
      if (visited >= limit) return;
      for (const edge of byFrom.get(token) ?? []) {
        visited += 1;
        if (edge.to === start) {
          if (path.length + 1 < 2) continue;
          const cycle = [...path, edge];
          const key = canonicalKey(cycle);
          if (!out.has(key)) out.set(key, cycle);
          continue;
        }
        if (path.length + 1 >= maxHops) continue;
        if (seen.has(edge.to)) continue;
        seen.add(edge.to);
        path.push(edge);
        walk(edge.to);
        path.pop();
        seen.delete(edge.to);
      }
    };
    walk(start);
  }
  return [...out.values()];
}

/** Rotation-independent key; directions stay distinct. */
export function canonicalKey<T>(cycle: readonly Edge<T>[]): string {
  if (cycle.length === 0) return '';
  const tokens = cycle.map((edge) => edge.from);
  let best = 0;
  for (let index = 1; index < tokens.length; index += 1) {
    const candidate = tokens[index];
    if (candidate !== undefined && tokens[best] !== undefined && candidate < tokens[best]!) best = index;
  }
  const rotated = [...cycle.slice(best), ...cycle.slice(0, best)];
  return rotated.map((edge) => `${edge.from}>${edge.to}:${edge.pool}:${edge.feePips}`).join('|');
}
