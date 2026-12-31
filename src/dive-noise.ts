// PURPOSE: Per-account dive rule measured against the account's own noise.
/**
 * Per-account dive rule measured against the account's own noise.
 *
 * The rule has no guessed health threshold. It uses the exact bigint health
 * samples already read for the account, computes each per-hour slope between
 * consecutive reads, takes the largest absolute earlier slope as that account's
 * own noise, and fires only when the latest downward slope is strictly greater
 * than `DIVE_NOISE_MULTIPLIER` times that noise. Four samples are the minimum
 * so at least three earlier slopes define the noise. A sample failure is never
 * added; the caller keeps the failed read as FAILED and does not call this.
 */
export const DIVE_MIN_SAMPLES = 4;
export const DIVE_HISTORY_SAMPLES = 8;
export const DIVE_NOISE_MULTIPLIER = 3n;
export const HOUR_MS = 3_600_000n;

export interface HealthSample {
  healthRaw: string | bigint;
  atMs: number;
}

export interface DiveNoiseResult {
  ready: boolean;
  diving: boolean;
  samples: number;
  currentSlopeRawPerHour: bigint | null;
  dropRateRawPerHour: bigint;
  noiseRawPerHour: bigint | null;
  thresholdRawPerHour: bigint | null;
  reason: string;
}

function abs(value: bigint): bigint {
  return value < 0n ? -value : value;
}

function parseRaw(value: string | bigint): bigint {
  if (typeof value === 'bigint') {
    if (value < 0n) throw new Error('dive noise: healthRaw must be non-negative');
    return value;
  }
  if (!/^\d+$/.test(value)) throw new Error(`dive noise: healthRaw "${value}" is not a non-negative integer`);
  return BigInt(value);
}

/** Latest sample plus up to `DIVE_HISTORY_SAMPLES - 1` earlier good samples. */
export function appendHealthSample(
  previous: readonly HealthSample[] | undefined,
  current: HealthSample,
): HealthSample[] {
  if (!Number.isFinite(current.atMs)) throw new Error('dive noise: sample atMs must be finite');
  const nextRaw = parseRaw(current.healthRaw);
  const existing = (previous ?? []).filter((sample) => Number.isFinite(sample.atMs) && parseRaw(sample.healthRaw) >= 0n);
  const last = existing[existing.length - 1];
  if (last !== undefined && current.atMs <= last.atMs) {
    throw new Error('dive noise: sample time must be later than the previous sample');
  }
  const withoutSameTime = existing.filter((sample) => sample.atMs !== current.atMs);
  const appended = [...withoutSameTime, { healthRaw: nextRaw.toString(), atMs: current.atMs }];
  return appended.slice(-DIVE_HISTORY_SAMPLES);
}

/** Pure rule over chronological good health samples. */
export function evaluateDiveNoise(samples: readonly HealthSample[]): DiveNoiseResult {
  if (samples.length < DIVE_MIN_SAMPLES) {
    return {
      ready: false,
      diving: false,
      samples: samples.length,
      currentSlopeRawPerHour: null,
      dropRateRawPerHour: 0n,
      noiseRawPerHour: null,
      thresholdRawPerHour: null,
      reason: `need ${DIVE_MIN_SAMPLES} good samples, have ${samples.length}; no dive call`,
    };
  }
  const ordered = samples
    .map((sample) => ({ raw: parseRaw(sample.healthRaw), atMs: sample.atMs }))
    .sort((a, b) => a.atMs - b.atMs);
  const slopes: bigint[] = [];
  for (let index = 1; index < ordered.length; index += 1) {
    const previous = ordered[index - 1];
    const current = ordered[index];
    if (previous === undefined || current === undefined) continue;
    const dt = current.atMs - previous.atMs;
    if (!Number.isFinite(dt) || dt <= 0) {
      return {
        ready: false,
        diving: false,
        samples: ordered.length,
        currentSlopeRawPerHour: null,
        dropRateRawPerHour: 0n,
        noiseRawPerHour: null,
        thresholdRawPerHour: null,
        reason: 'sample times are not strictly increasing; refusing to compute a rate',
      };
    }
    slopes.push(((current.raw - previous.raw) * HOUR_MS) / BigInt(dt));
  }
  const currentSlope = slopes[slopes.length - 1];
  if (currentSlope === undefined) {
    return {
      ready: false,
      diving: false,
      samples: ordered.length,
      currentSlopeRawPerHour: null,
      dropRateRawPerHour: 0n,
      noiseRawPerHour: null,
      thresholdRawPerHour: null,
      reason: 'no slope computed',
    };
  }
  let noise = 0n;
  for (const slope of slopes.slice(0, -1)) {
    const magnitude = abs(slope);
    if (magnitude > noise) noise = magnitude;
  }
  const threshold = noise * DIVE_NOISE_MULTIPLIER;
  const drop = currentSlope < 0n ? -currentSlope : 0n;
  const diving = drop > threshold;
  return {
    ready: true,
    diving,
    samples: ordered.length,
    currentSlopeRawPerHour: currentSlope,
    dropRateRawPerHour: drop,
    noiseRawPerHour: noise,
    thresholdRawPerHour: threshold,
    reason: diving
      ? `drop ${drop.toString()} raw/h exceeds ${DIVE_NOISE_MULTIPLIER.toString()}x own noise ${noise.toString()} raw/h`
      : `drop ${drop.toString()} raw/h is not above ${DIVE_NOISE_MULTIPLIER.toString()}x own noise ${noise.toString()} raw/h`,
  };
}
