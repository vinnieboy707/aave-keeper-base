import { describe, expect, it } from "vitest";
import { generateApiKey, isPlausibleKey, keyIdFromHash, secretsEqual, sha256Hex } from "../src/keys";
import { WATCHLIST_ADDRESSES, WATCHLIST_BY_ADDRESS, FEED_SOURCE } from "../src/watchlist";
import { readConfig, ConfigError } from "../src/config";

describe("key helpers", () => {
  it("generates a 256-bit key with the ahk_ prefix", () => {
    const key = generateApiKey();
    expect(isPlausibleKey(key)).toBe(true);
    expect(key.startsWith("ahk_")).toBe(true);
    expect(key).toHaveLength(4 + 43);
    expect(generateApiKey()).not.toBe(key);
  });

  it("rejects malformed keys", () => {
    expect(isPlausibleKey("ahk_short")).toBe(false);
    expect(isPlausibleKey("Bearer something")).toBe(false);
    expect(isPlausibleKey("")).toBe(false);
  });

  it("hashes to a stable 64-hex digest and derives a short key id", async () => {
    const hash = await sha256Hex("ahk_test");
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(await sha256Hex("ahk_test")).toBe(hash);
    expect(keyIdFromHash(hash)).toBe(`key_${hash.slice(0, 12)}`);
  });

  it("compares secrets in constant time and rejects a wrong value", async () => {
    expect(await secretsEqual("same-secret", "same-secret")).toBe(true);
    expect(await secretsEqual("same-secret", "same-secreX")).toBe(false);
    expect(await secretsEqual("short", "much-longer-secret")).toBe(false);
  });
});

describe("watchlist snapshot", () => {
  it("has 97 unique mainnet addresses and the expected pool", () => {
    expect(WATCHLIST_ADDRESSES).toHaveLength(97);
    expect(new Set(WATCHLIST_ADDRESSES.map((address) => address.toLowerCase())).size).toBe(97);
    expect(FEED_SOURCE.chainId).toBe(1);
    expect(FEED_SOURCE.watchlist.size).toBe(97);
    expect(FEED_SOURCE.pool).toBe("0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2");
    expect(WATCHLIST_BY_ADDRESS.size).toBe(97);
  });

  it("looks up an address without case sensitivity", () => {
    const first = WATCHLIST_ADDRESSES[0]!;
    expect(WATCHLIST_BY_ADDRESS.get(first.toUpperCase().replace("0X", "0x").toLowerCase())).toBe(first);
  });
});

describe("readConfig", () => {
  const base = {
    GLOBAL_DAILY_CAP: "100000",
    FREE_DAILY_LIMIT: "100",
    PAID_DAILY_LIMIT: "10000",
    CACHE_TTL_SECONDS: "12",
    RPC_HOSTS: "https://a.rpc,https://b.rpc",
  };

  it("reads valid config", () => {
    const config = readConfig(base);
    expect(config.globalDailyCap).toBe(100000);
    expect(config.freeDailyLimit).toBe(100);
    expect(config.paidDailyLimit).toBe(10000);
    expect(config.rpcHosts).toEqual(["https://a.rpc", "https://b.rpc"]);
    expect(config.cacheTtlSeconds).toBe(12);
  });

  it("refuses nonsense numbers and empty host lists instead of guessing", () => {
    expect(() => readConfig({ ...base, GLOBAL_DAILY_CAP: "lots" })).toThrow(ConfigError);
    expect(() => readConfig({ ...base, GLOBAL_DAILY_CAP: "0" })).toThrow(ConfigError);
    expect(() => readConfig({ ...base, FREE_DAILY_LIMIT: "200000" })).toThrow(ConfigError);
    expect(() => readConfig({ ...base, RPC_HOSTS: "," })).toThrow(ConfigError);
    expect(() => readConfig({ ...base, RPC_HOSTS: "not a url" })).toThrow(ConfigError);
  });
});
