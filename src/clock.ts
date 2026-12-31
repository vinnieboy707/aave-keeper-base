// PURPOSE: Dual time: UTC and the same moment in America/Los_Angeles.
/**
 * Dual time: UTC and the same moment in America/Los_Angeles.
 *
 * Chenzo reads times in California. Every attempt record and every log line
 * carries both the UTC instant and the Los Angeles local time for that exact
 * instant, so a reader never has to convert by hand and no mismatch can hide.
 */
const LOS_ANGELES_TIME_ZONE = 'America/Los_Angeles';

const losAngelesFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: LOS_ANGELES_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h12',
  timeZoneName: 'short',
});

function toDate(input: Date | number | string): Date {
  const date = input instanceof Date ? input : new Date(input);
  if (!Number.isFinite(date.getTime())) {
    throw new Error(`cannot format time: invalid date ${String(input)}`);
  }
  return date;
}

/** `2026-12-17 08:03 PM PST` for the same moment as `2026-12-18T04:03:00.000Z`. */
export function losAngelesTime(input: Date | number | string = new Date()): string {
  const date = toDate(input);
  const parts = losAngelesFormat.formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((entry) => entry.type === type)?.value ?? '';
  const hour = part('hour');
  const minute = part('minute');
  const period = part('dayPeriod');
  const zone = part('timeZoneName');
  return `${part('year')}-${part('month')}-${part('day')} ${hour}:${minute} ${period} ${zone}`;
}

export interface DualTime {
  /** UTC ISO instant, e.g. `2026-12-18T04:03:00.000Z`. */
  utc: string;
  /** Same moment in America/Los_Angeles, e.g. `2026-12-17 08:03 PM PST`. */
  losAngeles: string;
}

/** The UTC ISO string and the Los Angeles local time for one instant. */
export function dualTime(input: Date | number | string = new Date()): DualTime {
  const date = toDate(input);
  return { utc: date.toISOString(), losAngeles: losAngelesTime(date) };
}
