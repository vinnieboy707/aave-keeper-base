import { describe, expect, it } from "vitest";
import {
  decodeFunctionResult,
  encodeFunctionData,
  encodeFunctionResult,
  keccak256,
  parseAbi,
  toHex,
} from "viem";
import {
  buildFeed,
  compareByHealth,
  decodeAggregate3,
  decodeUserAccountData,
  DecodeError,
  encodeAggregate3,
  encodeGetUserAccountData,
  normaliseAddress,
  type AccountView,
  type FeedSource,
  type LiveRead,
} from "../src/aave";
import {
  CHAIN,
  NOMINAL_LIQUIDATION_BONUS_BPS,
  SELECTOR_AGGREGATE3,
  SELECTOR_GET_USER_ACCOUNT_DATA,
} from "../src/config";
import { formatUnits } from "../src/format";

const GUD_ABI = parseAbi([
  "function getUserAccountData(address user) view returns (uint256 totalCollateralBase, uint256 totalDebtBase, uint256 availableBorrowsBase, uint256 currentLiquidationThreshold, uint256 ltv, uint256 healthFactor)",
]);
const AGG_ABI = parseAbi([
  "function aggregate3((address target, bool allowFailure, bytes callData)[] calls) payable returns ((bool success, bytes returnData)[])",
]);

const ADDR_A = "0xe83f596297dc4ebbd97e7e17843716103cddbdf6";
const ADDR_B = "0x19647b0e6f6e3776378dac18047148d324472e02";

function accountDataHex(args: {
  collateral: bigint;
  debt: bigint;
  threshold: bigint;
  hf: bigint;
}): `0x${string}` {
  const words = [args.collateral, args.debt, 0n, args.threshold, 8000n, args.hf];
  return `0x${words.map((word) => word.toString(16).padStart(64, "0")).join("")}`;
}

const SOURCE: FeedSource = {
  chain: "ethereum",
  chainId: 1,
  pool: CHAIN.pool,
  multicall3: CHAIN.multicall3,
  watchlist: {
    size: 2,
    builtAtBlock: "26645822",
    builtAt: "2026-12-16T22:17:41.288Z",
    builtAtCalifornia: "2026-12-16 14:17:41 PST",
    rule: { minDebtUsd: 100000, maxHealthFactor: 1.1 },
    copiedFrom: "test",
  },
};

describe("contract selectors", () => {
  it("matches keccak256 of the function signatures", () => {
    expect(keccak256(toHex("getUserAccountData(address)")).slice(0, 10)).toBe(SELECTOR_GET_USER_ACCOUNT_DATA);
    expect(keccak256(toHex("aggregate3((address,bool,bytes)[])")).slice(0, 10)).toBe(SELECTOR_AGGREGATE3);
  });
});

describe("encodeAggregate3", () => {
  it("encodes exactly like viem for two calls", () => {
    const calls = [
      { target: CHAIN.pool, allowFailure: true, callData: encodeGetUserAccountData(ADDR_A) },
      { target: CHAIN.pool, allowFailure: true, callData: encodeGetUserAccountData(ADDR_B) },
    ];
    const ours = encodeAggregate3(calls);
    const viem = encodeFunctionData({
      abi: AGG_ABI,
      functionName: "aggregate3",
      args: [calls.map((call) => ({ target: call.target, allowFailure: call.allowFailure, callData: call.callData as `0x${string}` }))],
    });
    expect(ours).toBe(viem);
  });

  it("sends the pool address and the 20-byte user address in getUserAccountData", () => {
    const callData = encodeGetUserAccountData(ADDR_A.toUpperCase().replace("0X", "0x"));
    expect(callData).toBe(`${SELECTOR_GET_USER_ACCOUNT_DATA}${"0".repeat(24)}${ADDR_A.slice(2)}`);
    expect(callData).toHaveLength(10 + 64);
  });

  it("refuses a bad address", () => {
    expect(() => normaliseAddress("0x1234")).toThrow(/40 hex digits/);
    expect(() => encodeGetUserAccountData("not-an-address")).toThrow(/40 hex digits/);
  });
});

describe("decodeAggregate3", () => {
  it("round-trips a viem-encoded multicall result", () => {
    const inner = [
      accountDataHex({ collateral: 1_500_00000000n, debt: 1_400_00000000n, threshold: 9500n, hf: 1_005_000_000_000_000_000n }),
      accountDataHex({ collateral: 0n, debt: 0n, threshold: 0n, hf: 2n ** 256n - 1n }),
    ];
    const encoded = encodeFunctionResult({
      abi: AGG_ABI,
      functionName: "aggregate3",
      result: inner.map((returnData) => ({ success: true, returnData })),
    });
    const decoded = decodeAggregate3(encoded);
    expect(decoded).toHaveLength(2);
    expect(decoded[0]?.success).toBe(true);
    expect(decoded[0]?.returnData).toBe(inner[0]);
    expect(decoded[1]?.returnData).toBe(inner[1]);
    const viaViem = decodeFunctionResult({ abi: AGG_ABI, functionName: "aggregate3", data: encoded });
    expect(viaViem[0]?.success).toBe(true);
  });

  it("keeps a failed subcall marked as failed", () => {
    const encoded = encodeFunctionResult({
      abi: AGG_ABI,
      functionName: "aggregate3",
      result: [
        { success: false, returnData: "0x" },
        { success: true, returnData: accountDataHex({ collateral: 1n, debt: 1n, threshold: 1n, hf: 1n }) },
      ],
    });
    const decoded = decodeAggregate3(encoded);
    expect(decoded[0]?.success).toBe(false);
    expect(decoded[1]?.success).toBe(true);
  });

  it("refuses malformed hex", () => {
    expect(() => decodeAggregate3("0x123")).toThrow(DecodeError);
    expect(() => decodeAggregate3("not-hex")).toThrow(DecodeError);
    const badOffset = "0x" + "ff".repeat(32);
    expect(() => decodeAggregate3(badOffset)).toThrow(DecodeError);
    expect(() => decodeAggregate3("0x" + "00".repeat(31))).toThrow(DecodeError);
  });
});

describe("decodeUserAccountData and exact values", () => {
  it("decodes the six words and formats with full decimals", () => {
    const hex = accountDataHex({
      collateral: 1_771_411_72655841n,
      debt: 1_681_693_29012849n,
      threshold: 9500n,
      hf: 1_000_682_000_000_000_000n,
    });
    const data = decodeUserAccountData(hex);
    expect(data.totalCollateralBase).toBe(1_771_411_72655841n);
    expect(data.totalDebtBase).toBe(1_681_693_29012849n);
    expect(data.currentLiquidationThreshold).toBe(9500n);
    expect(data.healthFactor).toBe(1_000_682_000_000_000_000n);
    expect(formatUnits(data.healthFactor, 18)).toBe("1.000682000000000000");
    expect(formatUnits(data.totalDebtBase, 8)).toBe("1681693.29012849");
    expect(formatUnits(data.totalCollateralBase, 8)).toBe("1771411.72655841");
    // Bonus is debt * 5 at 10 decimals: exact 5% of the 8-decimal debt.
    expect(formatUnits(data.totalDebtBase * 5n, 10)).toBe("84084.6645064245");
  });

  it("matches viem decode of the same bytes", () => {
    const hex = accountDataHex({ collateral: 5n, debt: 7n, threshold: 8500n, hf: 999_000_000_000_000_000n });
    const viaViem = decodeFunctionResult({ abi: GUD_ABI, functionName: "getUserAccountData", data: hex });
    const ours = decodeUserAccountData(hex);
    expect(ours.totalCollateralBase).toBe(viaViem[0]);
    expect(ours.totalDebtBase).toBe(viaViem[1]);
    expect(ours.currentLiquidationThreshold).toBe(viaViem[3]);
    expect(ours.healthFactor).toBe(viaViem[5]);
  });

  it("refuses a wrong-length answer instead of padding it", () => {
    expect(() => decodeUserAccountData("0x" + "00".repeat(160))).toThrow(/192/);
  });
});

describe("buildFeed", () => {
  it("sorts lowest health first, separates zero-debt accounts and counts flags", () => {
    const watchlist = [ADDR_A, ADDR_B, "0x47f6604c7e2a5ae066b9272dfd693dac5ca65292"];
    const live: LiveRead = {
      block: 26741955n,
      rpcHost: "https://example.invalid",
      results: [
        { totalCollateralBase: 100n, totalDebtBase: 50n, availableBorrowsBase: 0n, currentLiquidationThreshold: 9500n, ltv: 8000n, healthFactor: 1_030_000_000_000_000_000n },
        { totalCollateralBase: 0n, totalDebtBase: 0n, availableBorrowsBase: 0n, currentLiquidationThreshold: 0n, ltv: 0n, healthFactor: 2n ** 256n - 1n },
        { totalCollateralBase: 100n, totalDebtBase: 100n, availableBorrowsBase: 0n, currentLiquidationThreshold: 9500n, ltv: 8000n, healthFactor: 980_000_000_000_000_000n },
      ],
    };
    const now = new Date("2026-12-30T08:35:00.000Z");
    const feed = buildFeed(SOURCE, watchlist, live, now, "2026-12-30 00:35:00 PST");
    expect(feed.schema).toBe("aave-health-feed/v1");
    expect(feed.block).toBe("26741955");
    expect(feed.counts).toEqual({ watchlistSize: 3, withDebt: 2, zeroDebt: 1, belowOne: 1, hot: 1, failed: 0 });
    expect(feed.accounts.map((account) => account.address)).toEqual([watchlist[2], watchlist[0]]);
    expect(feed.zeroDebtAddresses).toEqual([ADDR_B]);
    const liquidatable = feed.accounts[0];
    expect(liquidatable?.belowOne).toBe(true);
    expect(liquidatable?.hot).toBe(true);
    expect(liquidatable?.healthFactor).toBe("0.980000000000000000");
    expect(liquidatable?.liquidationBonusBps).toBe(NOMINAL_LIQUIDATION_BONUS_BPS);
    expect(liquidatable?.bonusUsd).toBe("0.0000000500");
    expect(feed.accounts[1]?.hot).toBe(false);
  });

  it("marks hot at exactly 1.02 and not at 1.020000000000000001", () => {
    const live: LiveRead = {
      block: 1n,
      rpcHost: "https://example.invalid",
      results: [
        { totalCollateralBase: 1n, totalDebtBase: 1n, availableBorrowsBase: 0n, currentLiquidationThreshold: 9500n, ltv: 8000n, healthFactor: 1_020_000_000_000_000_000n },
        { totalCollateralBase: 1n, totalDebtBase: 1n, availableBorrowsBase: 0n, currentLiquidationThreshold: 9500n, ltv: 8000n, healthFactor: 1_020_000_000_000_000_001n },
      ],
    };
    const feed = buildFeed(SOURCE, [ADDR_A, ADDR_B], live, new Date("2026-12-30T00:00:00.000Z"), "2026-12-29 16:00:00 PST");
    expect(feed.accounts[0]?.hot).toBe(true);
    expect(feed.accounts[1]?.hot).toBe(false);
    expect(feed.counts.hot).toBe(1);
  });

  it("refuses a result count that does not match the watchlist", () => {
    const live: LiveRead = { block: 1n, rpcHost: "x", results: [] };
    expect(() => buildFeed(SOURCE, [ADDR_A, ADDR_B], live, new Date(), "x")).toThrow(/does not match/);
  });

  it("compareByHealth orders by exact bigint value", () => {
    const mk = (hf: string): AccountView => ({
      address: ADDR_A,
      healthFactor: hf,
      healthFactorRaw: hf,
      totalDebtUsd: "1.00000000",
      totalCollateralUsd: "1.00000000",
      liquidationThresholdBps: 9500,
      liquidationBonusBps: 10500,
      bonusUsd: "0.5000000000",
      belowOne: false,
      hot: false,
    });
    const a = mk("1000000000000000002");
    const b = mk("1000000000000000001");
    expect([a, b].sort(compareByHealth)[0]).toBe(b);
  });
});
