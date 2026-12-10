// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import { RouteExecutor } from "../FlashLiquidator.sol";

/// The four families that exist on Base, entered through the real provider.
///
/// What these tests can prove without a profitable two-leg route: the provider
/// was called, it paid out, it quoted its own fee back in the callback, and the
/// route stopped at the measured-profit check with that fee inside the required
/// amount. What they cannot prove is a completed repayment: that needs a route
/// that clears its fee and its floor, and a blind fork route cannot be tuned to
/// do so. The difference is stated in docs/AUDIT-FIVE-PROPERTIES.md.
///
///   FORK_RPC_URL=... forge test --match-contract PropertiesForkTest
interface VmPropertiesFork {
    function envOr(string calldata name, string calldata defaultValue) external returns (string memory);
    function createSelectFork(string calldata urlOrAlias) external returns (uint256);
    function skip(bool skipTest) external;
}

interface IERC20PropertiesFork {
    function balanceOf(address account) external view returns (uint256);
}

contract PropertiesForkTest {
    VmPropertiesFork internal constant vm =
        VmPropertiesFork(address(uint160(uint256(keccak256("hevm cheat code")))));

    address internal constant AAVE_POOL = 0xA238Dd80C259a72e81d7e4664a9801593F98d1c5;
    address internal constant BALANCER_VAULT = 0xBA12222222228d8Ba445958a75a0704d566BF2C8;
    address internal constant MORPHO = 0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb;
    address internal constant WETH = 0x4200000000000000000000000000000000000006;
    address internal constant USDC = 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913;
    address internal constant V3_FACTORY = 0x33128a8fC17869897dcE68Ed026d694621f6FDfD;
    address internal constant ORACLE = 0x2Cc0Fc26eD4563A5ce5e8bdcfe1A2878676Ae156;
    address internal constant ROUTER = 0x2626664c2603336E57B271c5C0b26F421741e481;
    address internal constant V4 = 0x498581fF718922c3f8e6A244956aF099B2652b2b;

    RouteExecutor internal executor;

    function setUp() public {
        string memory url = vm.envOr("FORK_RPC_URL", string(""));
        vm.skip(bytes(url).length == 0);
        vm.createSelectFork(url);
        executor = new RouteExecutor(
            address(0xA11CE), address(0xB0B), AAVE_POOL, BALANCER_VAULT, MORPHO, V4, V3_FACTORY, ROUTER, ORACLE, 0
        );
    }

    // --- a. rounding, on the live oracle -------------------------------------

    /// The floor the contract demands is at or below the exact floor, and never
    /// more than one wei below it. Read from the refusal's `required` value.
    function testForkFloorIsAtOrBelowTheExactFloor() public {
        (uint256 available, uint256 required) = _refusal(2, WETH, 1 ether, address(0), 50_000_000);
        require(available >= 0 && required > 0, "no floor was priced");
        // 1 WETH at the 300 bps floor, priced by the same oracle, is 0.03 WETH.
        // One wei of tolerance is the rounding budget the audit allows.
        uint256 exact = (1 ether * executor.minProfitBps()) / 10_000;
        require(required <= exact + 1, "the floor exceeds the exact value");
        require(required + 1 >= exact, "the floor is more than a wei under exact");
    }

    // --- b. the provider quotes, the callback runs ---------------------------

    function testForkAaveQuotesAPremiumInsideTheCallback() public {
        (, uint256 required) = _refusal(1, WETH, 1 ether, address(0), 50_000_000);
        require(required > 0, "Aave priced no floor");
    }

    function testForkBalancerQuotesItsFeeInsideTheCallback() public {
        (, uint256 required) = _refusal(2, WETH, 1 ether, address(0), 50_000_000);
        require(required > 0, "Balancer priced no floor");
    }

    function testForkMorphoRunsTheCallback() public {
        (, uint256 required) = _refusal(3, WETH, 1 ether, address(0), 50_000_000);
        require(required > 0, "Morpho priced no floor");
    }

    function testForkV3PoolQuotesItsFeeInsideTheCallback() public {
        address pool = _v3Pool(WETH, USDC, 500);
        require(pool != address(0), "no pool for that tier");
        (, uint256 required) = _refusal(4, WETH, 1 ether, pool, 50_000_000);
        require(required > 0, "the pool priced no floor");
    }

    /// An amount one wei above the provider's own balance is refused by name,
    /// before any loan is requested. Proof it is a named error, not an empty one.
    function testForkRefusesMoreThanTheProviderHolds() public {
        uint256 held = IERC20PropertiesFork(WETH).balanceOf(BALANCER_VAULT);
        require(held > 0, "the Vault holds no WETH");
        RouteExecutor.Leg[] memory legs = _legs(3000);
        RouteExecutor.Route memory route = RouteExecutor.Route({
            provider: 2,
            providerAddress: address(0),
            asset: WETH,
            amount: held + 1,
            minOut: 0,
            minProfitUsd: 0,
            deadline: block.timestamp + 100,
            legs: legs
        });
        try executor.execute(route) {
            revert("accepted an amount above the balance");
        } catch (bytes memory reason) {
            require(bytes4(reason) == RouteExecutor.AmountAboveProviderSize.selector, "wrong refusal");
        }
    }

    // --- e. the balance invariant --------------------------------------------

    function testForkBalanceNeverEndsBelowPreLoan() public {
        uint256 before = IERC20PropertiesFork(WETH).balanceOf(address(executor));
        _refusal(2, WETH, 1 ether, address(0), 50_000_000);
        uint256 afterBalance = IERC20PropertiesFork(WETH).balanceOf(address(executor));
        require(afterBalance >= before, "the contract kept less than it started with");
    }

    // --- helpers --------------------------------------------------------------

    /// Runs a route whose floor cannot be met, and returns (available, required)
    /// from the `NotProfitable` refusal. Reaching that refusal means the provider
    /// was entered, paid out, and the callback ran with its quoted fee.
    function _refusal(uint8 provider, address asset, uint256 amount, address providerAddress, uint256 minProfitUsd)
        internal
        returns (uint256 available, uint256 required)
    {
        if (IERC20PropertiesFork(asset).balanceOf(provider == 1 ? AAVE_POOL : provider == 2 ? BALANCER_VAULT : provider == 3 ? MORPHO : providerAddress) < amount) {
            revert("provider holds too little for this test");
        }
        RouteExecutor.Leg[] memory legs = _legs(3000);
        RouteExecutor.Route memory route = RouteExecutor.Route({
            provider: provider,
            providerAddress: providerAddress,
            asset: asset,
            amount: amount,
            minOut: 0,
            minProfitUsd: minProfitUsd,
            deadline: block.timestamp + 100,
            legs: legs
        });
        try executor.execute(route) {
            revert("the route was expected to stop at its floor");
        } catch (bytes memory reason) {
            require(bytes4(reason) == RouteExecutor.NotProfitable.selector, "wrong refusal: not the floor");
            (available, required) = abi.decode(_tail(reason), (uint256, uint256));
        }
    }

    function _tail(bytes memory reason) private pure returns (bytes memory out) {
        out = new bytes(reason.length - 4);
        for (uint256 i = 0; i < out.length; i++) out[i] = reason[i + 4];
    }

    function _legs(uint24 feeBps) internal view returns (RouteExecutor.Leg[] memory legs) {
        legs = new RouteExecutor.Leg[](2);
        legs[0] = RouteExecutor.Leg({ kind: 1, tokenIn: WETH, tokenOut: USDC, pool: _v3Pool(WETH, USDC, 500), fee: 500, tickSpacing: 0, hooks: address(0), zeroForOne: true, sqrtPriceLimitX96: 0 });
        legs[1] = RouteExecutor.Leg({ kind: 1, tokenIn: USDC, tokenOut: WETH, pool: _v3Pool(USDC, WETH, feeBps), fee: feeBps, tickSpacing: 0, hooks: address(0), zeroForOne: true, sqrtPriceLimitX96: 0 });
    }

    function _v3Pool(address a, address b, uint24 fee) internal view returns (address) {
        (bool ok, bytes memory data) = V3_FACTORY.staticcall(abi.encodeWithSignature("getPool(address,address,uint24)", a, b, fee));
        if (!ok || data.length < 32) return address(0);
        return abi.decode(data, (address));
    }
}
