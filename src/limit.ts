// PURPOSE: Bounded concurrency, in one place.
/**
 * Bounded concurrency, in one place.
 *
 * The keeper, the replay tool and the head-start runner each grew their own
 * copy of this loop; the copies had already started to differ in edge cases
 * (one returned early on a hole in the array, one returned results). One
 * implementation, results in input order, at most `limit` in flight.
 */
export async function mapLimit<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const out = new Array<R>(items.length);
  let cursor = 0;
  const worker = async (): Promise<void> => {
    for (;;) {
      const index = cursor;
      cursor += 1;
      if (index >= items.length) return;
      const item = items[index];
      if (item === undefined) continue;
      out[index] = await fn(item);
    }
  };
  await Promise.all(Array.from({ length: Math.min(Math.max(1, limit), Math.max(1, items.length)) }, worker));
  return out;
}
