// SPDX-License-Identifier: MIT
// PURPOSE: Solidity source Pair Quotes.fork.t for aave-keeper-base.
// The six pools quoted here are allowlist rows in '../spec/keeper.spec.json'
// (`swapPaths`, allowed: true). If a row changes, this table changes with it: the
// test is the evidence that the specification's allowed paths pay for a bonus.
pragma solidity ^0.8.24;

/// The exit swap, quoted at the size a liquidation actually needs.
///
/// Six reserves on Base give a bonus big enough to be worth a route, and each has
/// one hookless Uniswap V3 pool deep enough to sell the seized collateral through
/// (docs/PROVIDER-AUDIT.md, section "Pair coverage on Base", read at block
/// 68,567,132). This suite asks QuoterV2 what the swap would actually pay for the
/// bonus-sized amount and fails when the answer is worse than the bonus: at that
/// point the "profit" is gone and the run is a loss.
///
/// Size: the ticket is the debt one run is sized against, and the collateral to
/// sell is ticket x bonus — between 5% and 10% more than the debt. Each row names
/// the ticket its pool can absorb, measured at block 68,568,292:
///
///   cbBTC clears a 100,000 USD ticket: at that size the swap pays 166 USD more
///   than the debt, because its WETH side holds 6.25M.
///   cbETH, wstETH, weETH, EURC and AAVE do not. At 100,000 USD their pools (WETH
///   side 19k, 39k, 25k, USDC side 60k, WETH side 109k) take 41-80% of the sale,
///   against a 5-10% bonus. Each ticket is 10,000 USD, the size the depth rule in
///   docs/PROVIDER-AUDIT.md promises. Promote one only after its pool grows, and
///   change its ticket here at the same time.
///
/// The second quote at a tenth of the ticket checks that the small size is not
/// quoted worse than the large one by more than TOLERANCE_BPS, which is how a pool
/// with no real depth shows up.
///
///   FORK_RPC_URL=... forge test --match-contract PairQuotesForkTest -vv
interface VmPairQuotes {
    function envOr(string calldata name, string calldata defaultValue) external returns (string memory);
    function createSelectFork(string calldata urlOrAlias) external returns (uint256);
    function skip(bool skipTest) external;
}

interface IERC20PairQuotes {
    function decimals() external view returns (uint8);
}

interface IAaveOraclePairQuotes {
    function getAssetPrice(address asset) external view returns (uint256);
}

interface IUniswapV3FactoryPairQuotes {
    function getPool(address tokenA, address tokenB, uint24 fee) external view returns (address);
}

/// QuoterV2 on Base. Not `view`: the real contract returns its answer by reverting.
interface IQuoterV2PairQuotes {
    struct QuoteExactInputSingleParams {
        address tokenIn;
        address tokenOut;
        uint256 amountIn;
        uint24 fee;
        uint160 sqrtPriceLimitX96;
    }

    function quoteExactInputSingle(QuoteExactInputSingleParams memory params)
        external
        returns (uint256 amountOut, uint160 sqrtPriceX96After, uint32 initializedTicksCrossed, uint256 gasEstimate);
}

contract PairQuotesForkTest {
    VmPairQuotes internal constant vm = VmPairQuotes(address(uint160(uint256(keccak256("hevm cheat code")))));

    address internal constant ORACLE = 0x2Cc0Fc26eD4563A5ce5e8bdcfe1A2878676Ae156;
    address internal constant V3_FACTORY = 0x33128a8fC17869897dcE68Ed026d694621f6FDfD;
    address internal constant QUOTER_V2 = 0x3d4e44Eb1374240CE5F1B871ab261CD16335B76a;
    address internal constant WETH = 0x4200000000000000000000000000000000000006;
    address internal constant USDC = 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913;

    /// Aave prices are USD with 8 decimals.
    uint256 internal constant USD = 1e8;
    /// The price-impact quote is taken at one tenth of a case's ticket.
    uint256 internal constant SMALL_DIVISOR = 10;
    /// How much worse the small quote may be than the large one, in bps. A pool
    /// with real depth quotes both sizes within a few bps of each other.
    int256 internal constant TOLERANCE_BPS = 50;

    struct Case {
        string name;
        address asset;
        address exitAsset;
        uint24 fee;
        address pool;
        uint256 bonusBps;
        /// The debt this pool can absorb, in USD with 8 decimals.
        uint256 ticketUsd;
    }

    // DSTest event names, so `forge test -vv` prints the numbers.
    event log_named_string(string key, string val);
    event log_named_uint(string key, uint256 val);
    event log_named_int(string key, int256 val);

    function setUp() public {
        string memory url = vm.envOr("FORK_RPC_URL", string(""));
        vm.skip(bytes(url).length == 0);
        vm.createSelectFork(url);
    }

    function _cases() internal pure returns (Case[] memory cases) {
        cases = new Case[](6);
        cases[0] = Case("cbETH", 0x2Ae3F1Ec7F1F5012CFEab0185bfc7aa3cf0DEc22, WETH, 100, 0xA9DaFa443a02FBc907Cb0093276B3E6F4ef02A46, 10_750, 10_000 * USD);
        cases[1] = Case("wstETH", 0xc1CBa3fCea344f92D9239c08C0568f6F2F0ee452, WETH, 100, 0x20E068D76f9E90b90604500B84c7e19dCB923e7e, 10_600, 10_000 * USD);
        cases[2] = Case("weETH", 0x04C0599Ae5A44757c0af6F9eC3b93da8976c150A, WETH, 100, 0xB1419a7f9e8c6e434B1D05377e0Dbc4154E3DE78, 10_750, 10_000 * USD);
        cases[3] = Case("cbBTC", 0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf, WETH, 500, 0x7AeA2E8A3843516afa07293a10Ac8E49906dabD1, 10_600, 100_000 * USD);
        cases[4] = Case("EURC", 0x60a3E35Cc302bFA44Cb288Bc5a4F316Fdb1adb42, USDC, 500, 0x7279c08A36333e12c3Fc81747963264c100D66fB, 10_500, 10_000 * USD);
        cases[5] = Case("AAVE", 0x63706e401c06ac8513145b7687A14804d17f814b, WETH, 3000, 0x2e86514CFd61Fb19c5cf2b879d536D273d6E693d, 11_000, 10_000 * USD);
    }

    /// The pool this route names must be the pool the factory returns, or the
    /// route would point at a different market than the scan measured.
    function testForkEveryPlannedPoolIsTheFactoryPool() public view {
        Case[] memory cases = _cases();
        for (uint256 i = 0; i < cases.length; i++) {
            address pool = IUniswapV3FactoryPairQuotes(V3_FACTORY).getPool(cases[i].asset, cases[i].exitAsset, cases[i].fee);
            require(pool != address(0), string.concat(cases[i].name, ": factory has no pool at that fee"));
            require(
                pool == cases[i].pool,
                string.concat(cases[i].name, ": the planned pool is not the factory's pool")
            );
        }
    }

    /// The quote for the amount a liquidation would sell must pay for the debt.
    /// Equal is a pass: the contract needs `swapOut >= owed`, not more.
    function testForkEveryPlannedExitQuotesAtLeastTheBonus() public {
        Case[] memory cases = _cases();
        for (uint256 i = 0; i < cases.length; i++) {
            Case memory c = cases[i];
            uint256 collateralIn = _collateralFor(c, c.ticketUsd);
            uint256 outUsd = _quoteUsd(c, collateralIn);

            emit log_named_string("asset", c.name);
            emit log_named_uint("  ticket USD (8 dec)", c.ticketUsd);
            emit log_named_uint("  collateral sold (raw)", collateralIn);
            emit log_named_uint("  proceeds USD (8 dec)", outUsd);
            int256 costBps = _costBps(c.ticketUsd, outUsd);
            emit log_named_int("  cost against the oracle, bps", costBps);
            emit log_named_uint("  bonus, bps", c.bonusBps - 10_000);

            require(
                outUsd >= c.ticketUsd,
                string.concat(
                    c.name,
                    ": the quote pays less than the debt, so the bonus is gone and the run is a loss"
                )
            );
            require(
                costBps <= int256(c.bonusBps - 10_000),
                string.concat(c.name, ": the swap costs more than the bonus it is meant to capture")
            );
        }
    }

    /// A pool that is deep quotes both sizes nearly the same. A pool that is not
    /// quotes the small size much better, and that gap is the loss nobody priced.
    function testForkSmallerSizesQuoteNoWorseThanLargeOnes() public {
        Case[] memory cases = _cases();
        for (uint256 i = 0; i < cases.length; i++) {
            Case memory c = cases[i];
            uint256 smallUsd = c.ticketUsd / SMALL_DIVISOR;
            uint256 bigUsd = _quoteUsd(c, _collateralFor(c, c.ticketUsd));
            uint256 smallOutUsd = _quoteUsd(c, _collateralFor(c, smallUsd));
            int256 bigCost = _costBps(c.ticketUsd, bigUsd);
            int256 smallCost = _costBps(smallUsd, smallOutUsd);

            emit log_named_string("asset", c.name);
            emit log_named_int("  cost at the ticket, bps", bigCost);
            emit log_named_int("  cost at a tenth, bps", smallCost);

            require(
                smallCost <= bigCost + TOLERANCE_BPS,
                string.concat(
                    c.name,
                    ": the small size is quoted worse than the large size by more than the tolerance"
                )
            );
        }
    }

    /// Collateral that repays `usd` of debt and takes the bonus with it.
    function _collateralFor(Case memory c, uint256 usd) internal view returns (uint256) {
        uint256 priceIn = IAaveOraclePairQuotes(ORACLE).getAssetPrice(c.asset);
        require(priceIn > 0, string.concat(c.name, ": the oracle returned no price"));
        uint256 decIn = IERC20PairQuotes(c.asset).decimals();
        return (usd * c.bonusBps * (10 ** decIn)) / (10_000 * priceIn);
    }

    /// QuoterV2's answer for one hop, converted to USD with the Aave oracle.
    function _quoteUsd(Case memory c, uint256 amountIn) internal returns (uint256) {
        uint256 amountOut;
        try IQuoterV2PairQuotes(QUOTER_V2).quoteExactInputSingle(
            IQuoterV2PairQuotes.QuoteExactInputSingleParams({
                tokenIn: c.asset,
                tokenOut: c.exitAsset,
                amountIn: amountIn,
                fee: c.fee,
                sqrtPriceLimitX96: 0
            })
        ) returns (uint256 out, uint160, uint32, uint256) {
            amountOut = out;
        } catch {
            revert(string.concat(c.name, ": QuoterV2 reverted, so the exit has no usable quote"));
        }
        require(amountOut > 0, string.concat(c.name, ": QuoterV2 returned zero"));

        uint256 priceOut = IAaveOraclePairQuotes(ORACLE).getAssetPrice(c.exitAsset);
        uint256 decOut = IERC20PairQuotes(c.exitAsset).decimals();
        return (amountOut * priceOut) / (10 ** decOut);
    }

    /// How much worse than the oracle value the quote is, in bps. Negative means
    /// the pool paid more than the oracle says, which the keeper keeps as profit.
    function _costBps(uint256 referenceUsd, uint256 outUsd) internal pure returns (int256) {
        return (int256(referenceUsd) - int256(outUsd)) * 10_000 / int256(referenceUsd);
    }
}
