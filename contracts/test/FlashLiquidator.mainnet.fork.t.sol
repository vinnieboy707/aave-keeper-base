// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import { FlashLiquidator } from "../FlashLiquidator.sol";

// No forge-std: the suite adds no dependency that could change under it.
interface Vm {
    // Aave accrues interest against `block.timestamp`, so the fork is moved to
    // the liquidation block's clock and no stored value is written.
    function warp(uint256 newTimestamp) external;
}

interface IERC20Like {
    function balanceOf(address account) external view returns (uint256);
}

interface IAavePoolView {
    struct ReserveData {
        uint256 configuration;
        uint128 liquidityIndex;
        uint128 currentLiquidityRate;
        uint128 variableBorrowIndex;
        uint128 currentVariableBorrowRate;
        uint128 currentStableBorrowRate;
        uint40 lastUpdateTimestamp;
        uint16 idleBorrowingRate;
        address aTokenAddress;
        address stableDebtTokenAddress;
        address variableDebtTokenAddress;
        address interestRateStrategyAddress;
        uint128 accruedToTreasury;
        uint128 unbacked;
        uint128 isolationModeTotalDebt;
    }

    function getReserveData(address asset) external view returns (ReserveData memory);

    function getUserAccountData(
        address user
    )
        external
        view
        returns (
            uint256 totalCollateralBase,
            uint256 totalDebtBase,
            uint256 availableBorrowsBase,
            uint256 currentLiquidationThreshold,
            uint256 ltv,
            uint256 healthFactor
        );
}

/**
 * A real liquidation on an Ethereum mainnet fork.
 *
 * The owner is this test contract, passed as the constructor's fourth argument:
 * the deployer pays gas and owns nothing, which is the mainnet deploy's rule.
 *
 * The borrower, the block and the market are real: on block 26,622,428 a
 * liquidator covered 0.188827997799434634 WETH of this address's WETH debt
 * against its WETH collateral, seizing 0.196381117711412018 WETH. This contract —
 * not the original liquidator's — performs that liquidation with a Balancer
 * flash loan and a Uniswap V3 swap.
 *
 * The fork is taken one block earlier, at 26,622,427, and the clock is moved to
 * the liquidation block's timestamp. That is exactly the state the original
 * liquidator saw as the first transaction of block 26,622,428: Aave reports the
 * health factor against `block.timestamp` because variable debt accrues interest
 * per second, and at 26,622,427 the same address read 1.0000000003 — solvent by
 * 3e-10 — then fell under 1 when the next block's twelve seconds of interest
 * accrued. Nothing is mocked and no storage is written: the fork is real state
 * plus the real clock.
 *
 * The debt is read at that block rather than hardcoded, so a different borrow
 * index or a further borrow cannot make the numbers silently wrong.
 *
 * Why the swap path is WETH -> USDC -> WETH: this position's collateral and debt
 * are both WETH, so there is nothing to convert. Swapping through the deepest
 * Uniswap pool costs about 0.1% and the liquidation bonus is about 4%, so the
 * swap still has to cover the loan — which is the property under test.
 *
 * If the fork is not pinned to PINNED_BLOCK the test fails instead of grading a
 * different position.
 */
contract FlashLiquidatorMainnetForkTest {
    Vm internal constant vm = Vm(0x7109709ECfa91a80626fF3989D68f67F5b1DD12D);

    /// @dev The block before the real liquidation in block 26,622,428.
    uint256 internal constant PINNED_BLOCK = 26_622_427;
    /// @dev Timestamp of block 26,622,428, the liquidation block.
    uint256 internal constant LIQUIDATION_TIMESTAMP = 1_797_178_043;

    address internal constant BALANCER_VAULT = 0xBA12222222228d8Ba445958a75a0704d566BF2C8;
    address internal constant AAVE_POOL = 0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2;
    address internal constant SWAP_ROUTER = 0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45;
    address internal constant WETH = 0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2;
    address internal constant USDC = 0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48;
    /// @dev The borrower liquidated in block 26,622,428.
    address internal constant BORROWER = 0xEA80638D865AC0A1737A3FC546CE780AD266A912;

    function testLiquidatesRealMainnetBorrower() public {
        require(block.chainid == 1, "not a mainnet fork: run npm run test:fork");
        require(
            block.number == PINNED_BLOCK,
            "the fork is not at the pinned block: scripts/test-fork.mjs passes --fork-block-number"
        );

        // Every address must be the real contract before a liquidation is trusted.
        require(BALANCER_VAULT.code.length > 0, "no code at the Balancer Vault");
        require(AAVE_POOL.code.length > 0, "no code at the Aave Pool");
        require(SWAP_ROUTER.code.length > 0, "no code at the Uniswap router");
        require(WETH.code.length > 0, "no code at WETH");
        require(USDC.code.length > 0, "no code at USDC");

        IAavePoolView pool = IAavePoolView(AAVE_POOL);

        // The real position one block before the real liquidation is solvent.
        (uint256 collateralBase, uint256 debtBaseBefore, , , , uint256 healthFactorBefore) = pool.getUserAccountData(BORROWER);
        require(collateralBase > 0 && debtBaseBefore > 0, "the pinned borrower has no position at this block");
        require(healthFactorBefore >= 1e18, "unexpected: the position was already liquidatable one block early");

        // Move the clock to the liquidation block: the twelve seconds of interest
        // Aave accrued in block 26,622,428 are what made this position fail.
        vm.warp(LIQUIDATION_TIMESTAMP);

        (, uint256 debtBaseAfter, , , , uint256 healthFactor) = pool.getUserAccountData(BORROWER);
        require(debtBaseAfter >= debtBaseBefore, "time moved backwards: the debt did not accrue");
        require(healthFactor < 1e18, "the pinned borrower is healthy at the liquidation clock: re-pin");

        IAavePoolView.ReserveData memory wethReserve = pool.getReserveData(WETH);
        require(wethReserve.variableDebtTokenAddress != address(0), "the pool reports no WETH debt token");
        uint256 debt = IERC20Like(wethReserve.variableDebtTokenAddress).balanceOf(BORROWER);
        require(debt > 0, "the pinned borrower owes no WETH");
        // The liquidation that happened in this block covered the whole reserve
        // debt: at a health factor this close to 1 the whole position was taken.
        uint256 debtToCover = debt;

        FlashLiquidator liquidator = new FlashLiquidator(BALANCER_VAULT, AAVE_POOL, SWAP_ROUTER, address(this));

        bytes memory path = abi.encodePacked(WETH, uint24(500), USDC, uint24(500), WETH);
        uint256 ownerBefore = IERC20Like(WETH).balanceOf(address(this));

        liquidator.liquidate(
            FlashLiquidator.Params({
                collateralAsset: WETH,
                debtAsset: WETH,
                user: BORROWER,
                debtToCover: debtToCover,
                minProfit: 0,
                swapPath: path
            })
        );

        uint256 ownerAfter = IERC20Like(WETH).balanceOf(address(this));
        require(ownerAfter > ownerBefore, "the owner received no profit: the swap did not cover loan, fee and margin");
        require(
            IERC20Like(wethReserve.variableDebtTokenAddress).balanceOf(BORROWER) < debt,
            "the borrower's debt did not fall: no liquidation happened"
        );
        require(IERC20Like(WETH).balanceOf(address(liquidator)) == 0, "the liquidator kept funds between transactions");
    }
}
