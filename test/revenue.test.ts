import { describe, expect, it } from "vitest";
import { formatCents, listDays, parseUsdToCents, RevenueError } from "../src/revenue";

describe("revenue amount helpers", () => {
  it("parses dollar strings and numbers to whole cents without floats", () => {
    expect(parseUsdToCents("29.00")).toBe(2900);
    expect(parseUsdToCents("29")).toBe(2900);
    expect(parseUsdToCents("0.5")).toBe(50);
    expect(parseUsdToCents("0.05")).toBe(5);
    expect(parseUsdToCents(29)).toBe(2900);
    expect(parseUsdToCents("0")).toBe(0);
  });

  it("rejects bad amounts instead of guessing", () => {
    expect(() => parseUsdToCents("29.005")).toThrow(RevenueError);
    expect(() => parseUsdToCents("-1")).toThrow(RevenueError);
    expect(() => parseUsdToCents("abc")).toThrow(RevenueError);
    expect(() => parseUsdToCents(Number.NaN)).toThrow(RevenueError);
    expect(() => parseUsdToCents(undefined)).toThrow(RevenueError);
  });

  it("formats cents as dollars with two decimals", () => {
    expect(formatCents(0)).toBe("0.00");
    expect(formatCents(5)).toBe("0.05");
    expect(formatCents(2900)).toBe("29.00");
    expect(formatCents(123456)).toBe("1234.56");
  });
});

describe("revenue day ranges", () => {
  it("lists every UTC day from and to, both included", () => {
    expect(listDays("2026-12-31", "2026-12-31")).toEqual(["2026-12-31"]);
    expect(listDays("2026-12-30", "2027-01-01")).toEqual(["2026-12-30", "2026-12-31", "2027-01-01"]);
  });

  it("rejects reversed ranges and impossible days", () => {
    expect(() => listDays("2027-01-01", "2026-12-31")).toThrow(RevenueError);
    expect(() => listDays("2026-02-30", "2026-03-01")).toThrow(RevenueError);
    expect(() => listDays("2026-1-1", "2026-01-02")).toThrow(RevenueError);
  });
});
