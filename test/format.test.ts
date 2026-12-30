import { describe, expect, it } from "vitest";
import {
  formatCalifornia,
  formatUnits,
  isUtcDay,
  nextUtcMidnightEpochSeconds,
  utcDay,
} from "../src/format";

describe("formatUnits", () => {
  it("keeps every decimal place", () => {
    expect(formatUnits(0n, 18)).toBe("0.000000000000000000");
    expect(formatUnits(1n, 18)).toBe("0.000000000000000001");
    expect(formatUnits(1_000_682_000_000_000_000n, 18)).toBe("1.000682000000000000");
    expect(formatUnits(1_681_693_29012849n, 8)).toBe("1681693.29012849");
    expect(formatUnits(84084_6645064245n, 10)).toBe("84084.6645064245");
    expect(formatUnits(42n, 0)).toBe("42");
  });

  it("refuses negative values", () => {
    expect(() => formatUnits(-1n, 8)).toThrow(RangeError);
  });
});

describe("UTC day helpers", () => {
  it("uses the UTC calendar day", () => {
    expect(utcDay(new Date("2026-12-30T23:59:59.999Z"))).toBe("2026-12-30");
    expect(utcDay(new Date("2026-12-31T00:00:00.000Z"))).toBe("2026-12-31");
  });

  it("finds the next 00:00 UTC", () => {
    const reset = nextUtcMidnightEpochSeconds(new Date("2026-12-30T08:35:00.000Z"));
    expect(new Date(reset * 1000).toISOString()).toBe("2026-12-31T00:00:00.000Z");
  });

  it("validates day strings strictly", () => {
    expect(isUtcDay("2026-12-30")).toBe(true);
    expect(isUtcDay("2026-02-30")).toBe(false);
    expect(isUtcDay("2026-12-30T00:00:00Z")).toBe(false);
    expect(isUtcDay("30-12-2026")).toBe(false);
  });
});

describe("California time", () => {
  it("prints Pacific Standard Time in winter", () => {
    expect(formatCalifornia(new Date("2026-12-30T08:35:00.946Z"))).toBe("2026-12-30 00:35:00 PST");
  });

  it("prints Pacific Daylight Time in summer", () => {
    expect(formatCalifornia(new Date("2026-07-01T19:05:07.000Z"))).toBe("2026-07-01 12:05:07 PDT");
  });
});
