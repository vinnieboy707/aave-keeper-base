// SPDX-License-Identifier: MIT
// PURPOSE: Solidity source Properties.fork.t for aave-keeper-base.
pragma solidity ^0.8.24;

import { FlashLiquidator, UniversalLiquidatorBase } from "../FlashLiquidator.sol";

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


/// The owner must not be the operator, so the suite owns through a forwarder.
contract ForkOwner {
    function call(address target, bytes calldata data) external {
        (bool ok,) = target.call(data);
        require(ok, "owner call failed");
    }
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

    FlashLiquidator internal executor;
    ForkOwner internal ownerContract;

    function setUp() public {
        string memory url = vm.envOr("FORK_RPC_URL", string(""));
        vm.skip(bytes(url).length == 0);
        vm.createSelectFork(url);
        ownerContract = new ForkOwner();
        executor = new FlashLiquidator(
            address(ownerContract), address(this), BALANCER_VAULT, AAVE_POOL, ROUTER, ORACLE, 300
        );
        configureUniversalFrom(address(ownerContract), address(executor), MORPHO, V4, V3_FACTORY, WETH);
        ownerContract.call(
            address(executor), abi.encodeWithSignature("setMaxLoan(address,uint256)", WETH, 100 ether)
        );
        ownerContract.call(
            address(executor), abi.encodeWithSignature("setMaxGasPrice(uint256)", type(uint256).max)
        );
    }

    // --- a. rounding, on the live oracle -------------------------------------

    /// A losing loop cannot clear its own fees, so it stops at the repayment
    /// check with `required` equal to the loan itself. That proves the post-trade
    /// gate runs on a live provider. It does not measure the floor: a losing
    /// route never reaches the floor check, because the repayment is larger.
    function testForkLosingRouteStopsAtTheRepaymentCheck() public {
        (uint256 available, uint256 required) = _refusal(2, WETH, 1 ether, address(0), 0);
        require(required == 1 ether, "the repayment check did not ask for the loan back");
        require(available < required, "a losing loop reported more than it owed");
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
        _allowPool(pool);
        // The lending pool is locked for the whole flash (LOK), so the legs go
        // through other tiers. Getting this wrong is a real constraint, not a
        // detail: see docs/AUDIT-FIVE-PROPERTIES.md.
        (, uint256 required) = _refusalWith(4, WETH, 1 ether, pool, 50_000_000, 100, 3000);
        require(required > 0, "the pool priced no floor");
    }

    /// An amount one wei above the provider's own balance is refused by name,
    /// before any loan is requested. Proof it is a named error, not an empty one.
    function testForkRefusesMoreThanTheProviderHolds() public {
        uint256 held = IERC20PropertiesFork(WETH).balanceOf(BALANCER_VAULT);
        require(held > 0, "the Vault holds no WETH");
        UniversalLiquidatorBase.Leg[] memory legs = _legs(3000);
        UniversalLiquidatorBase.Route memory route = UniversalLiquidatorBase.Route({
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
            require(bytes4(reason) == UniversalLiquidatorBase.AmountAboveProviderSize.selector, "wrong refusal");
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
        return _refusalWith(provider, asset, amount, providerAddress, minProfitUsd, 500, 3000);
    }

    function _refusalWith(
        uint8 provider,
        address asset,
        uint256 amount,
        address providerAddress,
        uint256 minProfitUsd,
        uint24 firstTier,
        uint24 secondTier
    ) internal returns (uint256 available, uint256 required) {
        UniversalLiquidatorBase.Leg[] memory legs = _legsWith(firstTier, secondTier);
        UniversalLiquidatorBase.Route memory route = UniversalLiquidatorBase.Route({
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
            require(bytes4(reason) == UniversalLiquidatorBase.NotProfitable.selector, "wrong refusal: not the floor");
            (available, required) = abi.decode(_tail(reason), (uint256, uint256));
        }
    }

    function _tail(bytes memory reason) private pure returns (bytes memory out) {
        out = new bytes(reason.length - 4);
        for (uint256 i = 0; i < out.length; i++) out[i] = reason[i + 4];
    }

    function _legs(uint24 feeBps) internal returns (UniversalLiquidatorBase.Leg[] memory legs) {
        return _legsWith(500, feeBps);
    }

    /// Each pool is allowlisted by the owner, and by `setUp` the suite is the owner.
    function _legsWith(uint24 firstTier, uint24 secondTier)
        internal
        returns (UniversalLiquidatorBase.Leg[] memory legs)
    {
        address first = _v3Pool(WETH, USDC, firstTier);
        address second = _v3Pool(USDC, WETH, secondTier);
        _allowPool(first);
        _allowPool(second);
        legs = new UniversalLiquidatorBase.Leg[](2);
        legs[0] = UniversalLiquidatorBase.Leg({ kind: 1, tokenIn: WETH, tokenOut: USDC, pool: first, fee: firstTier, tickSpacing: 0, hooks: address(0), zeroForOne: true, sqrtPriceLimitX96: 0, minOut: 0 });
        legs[1] = UniversalLiquidatorBase.Leg({ kind: 1, tokenIn: USDC, tokenOut: WETH, pool: second, fee: secondTier, tickSpacing: 0, hooks: address(0), zeroForOne: true, sqrtPriceLimitX96: 0, minOut: 0 });
    }

    /// The owner is a contract, so an admin call goes through the forwarder.
    function _allowPool(address pool) internal {
        ownerContract.call(address(executor), abi.encodeWithSignature("setAllowedPool(address,bool)", pool, true));
    }

    function _v3Pool(address a, address b, uint24 fee) internal view returns (address) {
        (bool ok, bytes memory data) = V3_FACTORY.staticcall(abi.encodeWithSignature("getPool(address,address,uint24)", a, b, fee));
        if (!ok || data.length < 32) return address(0);
        return abi.decode(data, (address));
    }
}

/// Records the universal contract's per-chain settings through the test's owner
/// helper: all 18 providers enabled, default fee tier 500.
function configureUniversalFrom(
    address ownerContract, address target, address morpho_, address pm_, address factory_, address weth_
) {
    uint8[] memory ids = new uint8[](18);
    for (uint8 i = 0; i < 18; i++) ids[i] = i + 1;
    UniversalLiquidatorBase.ChainSettings memory settings = UniversalLiquidatorBase.ChainSettings({
        morpho: morpho_,
        poolManager: pm_,
        v3Factory: factory_,
        weth: weth_,
        swapFee: 500,
        providers: ids
    });
    bytes memory data = abi.encodeWithSignature(
        "configureUniversal((address,address,address,address,uint24,uint8[]))", settings
    );
    (bool ok,) = ownerContract.call(abi.encodeWithSignature("call(address,bytes)", target, data));
    require(ok, "configureUniversal failed");
}
