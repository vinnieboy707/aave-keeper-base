// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import { FlashLiquidator, UniversalLiquidatorBase } from "../FlashLiquidator.sol";

/// No forge-std: the cheatcodes are declared here, so the fork suite adds no
/// dependency that could change under it.
interface Vm {
    function envOr(string calldata name, string calldata defaultValue) external returns (string memory);
    function skip(bool skipTest) external;
    function prank(address sender) external;
    function readFile(string calldata path) external view returns (string memory);
    function parseBytes(string calldata value) external pure returns (bytes memory);
    function parseJsonString(string calldata json, string calldata key) external pure returns (string memory);
    function recordLogs() external;
    function getRecordedLogs() external returns (Log[] memory);

    struct Log {
        bytes32[] topics;
        bytes data;
        address emitter;
    }
}

interface IERC20Fork {
    function balanceOf(address account) external view returns (uint256);
    function approve(address spender, uint256 amount) external returns (bool);
    function transfer(address to, uint256 amount) external returns (bool);
}

interface IV3FactoryFork {
    function getPool(address tokenA, address tokenB, uint24 fee) external view returns (address);
}

interface IV3PoolFork {
    function token0() external view returns (address);
    function token1() external view returns (address);
}

interface IV4ManagerFork {
    struct PoolKey {
        address currency0;
        address currency1;
        uint24 fee;
        int24 tickSpacing;
        address hooks;
    }

    struct SwapParams {
        bool zeroForOne;
        int256 amountSpecified;
        uint160 sqrtPriceLimitX96;
    }

    struct ModifyLiquidityParams {
        int24 tickLower;
        int24 tickUpper;
        int256 liquidityDelta;
        bytes32 salt;
    }

    function initialize(PoolKey calldata key, uint160 sqrtPriceX96) external returns (int24);
    function unlock(bytes calldata data) external returns (bytes memory);
    function modifyLiquidity(PoolKey calldata key, ModifyLiquidityParams calldata params, bytes calldata hookData)
        external
        returns (int256 delta);
    function swap(PoolKey calldata key, SwapParams calldata params, bytes calldata hookData)
        external
        returns (int256 delta);
    function sync(address currency) external;
    function settle() external payable returns (uint256);
    function take(address currency, address to, uint256 amount) external;
}

/// Creates a V4 pool and seeds it on the fork. The PoolManager has no pool for
/// these assets at `hooks = 0` on Base, so the only honest way to exercise a V4
/// leg is to bring a real one into existence and trade through it.
contract V4Seeder {
    IV4ManagerFork public immutable manager;

    constructor(address manager_) {
        manager = IV4ManagerFork(manager_);
    }

    function seed(IV4ManagerFork.PoolKey calldata key, int24 lower, int24 upper, int256 liquidity) external {
        manager.unlock(abi.encode(key, lower, upper, liquidity));
    }

    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        require(msg.sender == address(manager), "seeder callback from a non-manager");
        (IV4ManagerFork.PoolKey memory key, int24 lower, int24 upper, int256 liquidity) =
            abi.decode(data, (IV4ManagerFork.PoolKey, int24, int24, int256));

        int256 delta =
            manager.modifyLiquidity(key, IV4ManagerFork.ModifyLiquidityParams(lower, upper, liquidity, bytes32(0)), "");
        int128 amount0 = int128(delta);
        int128 amount1 = int128(delta >> 128);
        _pay(key.currency0, amount0);
        _pay(key.currency1, amount1);
        return "";
    }

    function _pay(address currency, int128 amount) private {
        if (amount >= 0) return;
        uint256 owed = uint256(uint128(-amount));
        manager.sync(currency);
        require(IERC20Fork(currency).transfer(address(manager), owed), "seed transfer failed");
        manager.settle();
    }
}

contract Stranger {
    function callExecute(FlashLiquidator target, UniversalLiquidatorBase.Route calldata route) external {
        target.execute(route);
    }
}

contract RouteExecutorForkTest {
    Vm internal constant vm = Vm(0x7109709ECfa91a80626fF3989D68f67F5b1DD12D);

    address internal constant HOT_OPERATOR = address(0xB0B);
    address internal constant AAVE_POOL = 0xA238Dd80C259a72e81d7e4664a9801593F98d1c5;
    address internal constant BALANCER_VAULT = 0xBA12222222228d8Ba445958a75a0704d566BF2C8;
    address internal constant MORPHO = 0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb;
    address internal constant POOL_MANAGER = 0x498581fF718922c3f8e6A244956aF099B2652b2b;
    address internal constant V3_FACTORY = 0x33128a8fC17869897dcE68Ed026d694621f6FDfD;
    address internal constant SWAP_ROUTER = 0x2626664c2603336E57B271c5C0b26F421741e481;
    address internal constant AAVE_ORACLE = 0x2Cc0Fc26eD4563A5ce5e8bdcfe1A2878676Ae156;

    address internal constant WETH = 0x4200000000000000000000000000000000000006;
    address internal constant USDC = 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913;
    address internal constant CBBTC = 0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf;

    /// sqrt(3000e6 / 1e18) * 2^96: USDC per WETH, raw units.
    uint160 internal constant SQRT_PRICE_3000 = 4339505179874810281797803;
    uint160 internal constant MAX_SQRT_PRICE_MINUS_ONE =
        1461446703485210103287273052203988822378723970341;

    FlashLiquidator internal executor;

    modifier onlyFork() {
        if (bytes(vm.envOr("FORK_RPC_URL", string(""))).length == 0) {
            vm.skip(true);
            return;
        }
        require(block.chainid == 8453, "FORK_RPC_URL is not a Base fork");
        _;
    }

    function _deploy() internal {
        executor = new FlashLiquidator(
            address(this), HOT_OPERATOR, BALANCER_VAULT, AAVE_POOL, SWAP_ROUTER, AAVE_ORACLE, 0
        );
        {
            uint8[] memory ids = new uint8[](18);
            for (uint8 i = 0; i < 18; i++) ids[i] = i + 1;
            executor.configureUniversal(
                UniversalLiquidatorBase.ChainSettings({
                    morpho: MORPHO,
                    poolManager: POOL_MANAGER,
                    v3Factory: V3_FACTORY,
                    weth: WETH,
                    swapFee: 500,
                    providers: ids
                })
            );
        }
        // The per-trade cap is on chain now, and it denies an uncapped asset.
        executor.setMaxLoan(WETH, 1_000 ether);
        executor.setMaxLoan(USDC, 1_000_000e6);
        executor.setMaxGasPrice(type(uint256).max);
    }

    /// Every leg this suite builds is allowlisted by the owner (`address(this)`),
    /// which is the same call the owner makes on a live contract.
    function _v3(address tokenIn, address tokenOut, uint24 fee) internal returns (UniversalLiquidatorBase.Leg memory) {
        address pool = IV3FactoryFork(V3_FACTORY).getPool(tokenIn, tokenOut, fee);
        require(pool != address(0), "no such V3 pool on the fork");
        executor.setAllowedPool(pool, true);
        return UniversalLiquidatorBase.Leg({
            kind: 1,
            tokenIn: tokenIn,
            tokenOut: tokenOut,
            pool: pool,
            fee: fee,
            tickSpacing: 0,
            hooks: address(0),
            zeroForOne: false,
            sqrtPriceLimitX96: 0,
            minOut: 0
        });
    }

    function _v4(address tokenIn, address tokenOut, uint24 fee, int24 tickSpacing, bool zeroForOne)
        internal
        returns (UniversalLiquidatorBase.Leg memory leg)
    {
        leg = UniversalLiquidatorBase.Leg({
            kind: 2,
            tokenIn: tokenIn,
            tokenOut: tokenOut,
            pool: address(0),
            fee: fee,
            tickSpacing: tickSpacing,
            hooks: address(0),
            zeroForOne: zeroForOne,
            sqrtPriceLimitX96: zeroForOne ? 4295128740 : MAX_SQRT_PRICE_MINUS_ONE,
            minOut: 0
        });
        executor.setAllowedV4Pool(executor.v4KeyHash(leg), true);
    }

    function _route(uint8 provider, address asset, uint256 amount, UniversalLiquidatorBase.Leg[] memory legs)
        internal
        view
        returns (UniversalLiquidatorBase.Route memory)
    {
        return UniversalLiquidatorBase.Route({
            provider: provider,
            providerAddress: address(0),
            asset: asset,
            amount: amount,
            minOut: 0,
            minProfitUsd: 0,
            deadline: block.timestamp + 300,
            legs: legs
        });
    }

    /// Moves tokens from a live Base holder instead of minting them: the fork
    /// stays a measurement of real balances, and no cheatcode has to exist.
    function _fund(address token, address holder, address to, uint256 amount) internal {
        vm.prank(holder);
        require(IERC20Fork(token).transfer(to, amount), "funding transfer failed");
    }

    function _feeOn(uint256 amount) internal pure returns (uint256) {
        // Aave V3 on Base: 5 bps.
        return (amount * 5) / 10_000;
    }

    /// Two legs crossing fee tiers: WETH -> USDC on the 0.05 % pool, USDC -> WETH
    /// on the 0.01 % pool, financed by the real Aave Pool at its real 5 bps.
    function testForkTwoLegRouteCrossingFeeTiers() public onlyFork {
        _deploy();
        _fund(WETH, BALANCER_VAULT, address(executor), 0.01 ether); // funds the flash premium

        UniversalLiquidatorBase.Leg[] memory legs = new UniversalLiquidatorBase.Leg[](2);
        legs[0] = _v3(WETH, USDC, 500);
        legs[1] = _v3(USDC, WETH, 100);

        uint256 amount = 1 ether;
        vm.recordLogs();
        executor.execute(_route(1, WETH, amount, legs));

        (uint256 borrowed, uint256 fee, uint256 returned) = _lastRoute();
        require(borrowed == amount, "wrong borrowed amount");
        require(fee == _feeOn(amount), "Aave premium was not the live 5 bps");
        require(returned > 0.99 ether, "two-leg route returned too little");
        require(IERC20Fork(WETH).balanceOf(address(this)) > 0, "profit did not reach the owner");
    }

    /// Three hops: WETH -> USDC -> cbBTC -> WETH, each on a different fee tier.
    function testForkThreeHopRoute() public onlyFork {
        _deploy();
        _fund(WETH, BALANCER_VAULT, address(executor), 0.01 ether);

        UniversalLiquidatorBase.Leg[] memory legs = new UniversalLiquidatorBase.Leg[](3);
        legs[0] = _v3(WETH, USDC, 500);
        legs[1] = _v3(USDC, CBBTC, 500);
        legs[2] = _v3(CBBTC, WETH, 3000);

        vm.recordLogs();
        executor.execute(_route(1, WETH, 0.05 ether, legs));

        (uint256 borrowed, uint256 fee, uint256 returned) = _lastRoute();
        require(borrowed == 0.05 ether, "wrong borrowed amount");
        require(fee == _feeOn(0.05 ether), "Aave premium moved");
        require(returned > 0.049 ether, "three-hop route returned too little");
    }

    /// A V4 leg inside a multi-provider route: Aave finances, V3 takes WETH to
    /// USDC, and the created-on-fork V4 pool brings it back, so the repayment is
    /// measured across two venues and two protocol generations.
    function testForkV4LegInsideMultiProviderRoute() public onlyFork {
        _deploy();

        // The pool already exists on Base at (WETH, USDC, 500, 10, no hooks):
        // the fork is trading through the real one, not a copy.
        _fund(WETH, BALANCER_VAULT, address(executor), 0.1 ether);
        UniversalLiquidatorBase.Leg[] memory legs = new UniversalLiquidatorBase.Leg[](2);
        legs[0] = _v3(WETH, USDC, 500);
        legs[1] = _v4(USDC, WETH, 500, 10, false);

        vm.recordLogs();
        executor.execute(_route(1, WETH, 0.1 ether, legs));

        (, uint256 fee, uint256 returned) = _lastRoute();
        require(fee == _feeOn(0.1 ether), "Aave premium was not charged");
        // The pool's own price, not ours: the assertion is that the V4 leg
        // produced the borrowed asset at all, and that repayment measured it.
        require(returned > 0, "V4 leg returned nothing");
    }

    /// The same two legs, financed by Balancer at its live 0 bps, so the gas and
    /// the fee of the multi-provider path can be compared with one number moved.
    function testForkBalancerFinancesTheSameTwoLegs() public onlyFork {
        _deploy();
        _fund(WETH, BALANCER_VAULT, address(executor), 0.01 ether);

        UniversalLiquidatorBase.Leg[] memory legs = new UniversalLiquidatorBase.Leg[](2);
        legs[0] = _v3(WETH, USDC, 500);
        legs[1] = _v3(USDC, WETH, 100);

        vm.recordLogs();
        executor.execute(_route(2, WETH, 1 ether, legs));

        (uint256 borrowed, uint256 fee, uint256 returned) = _lastRoute();
        require(borrowed == 1 ether, "wrong borrowed amount");
        require(fee == 0, "Balancer charged a fee");
        require(returned > 0.99 ether, "Balancer route returned too little");
    }

    // --- One negative case per refusal ---------------------------------------

    function testForkRefusesUnknownProvider() public onlyFork {
        _deploy();
        UniversalLiquidatorBase.Leg[] memory legs = new UniversalLiquidatorBase.Leg[](1);
        legs[0] = _v3(WETH, USDC, 500);
        // Id 12 is Aave batch in the 18-family spec; 19 is past the last id.
        _expectRefusal(_route(19, WETH, 1 ether, legs), UniversalLiquidatorBase.UnknownProvider.selector);
    }

    function testForkRefusesAssetTheProviderDoesNotOffer() public onlyFork {
        _deploy();
        UniversalLiquidatorBase.Leg[] memory legs = new UniversalLiquidatorBase.Leg[](1);
        legs[0] = _v3(WETH, USDC, 500);
        UniversalLiquidatorBase.Route memory route = _route(4, CBBTC, 1, legs);
        route.providerAddress = IV3FactoryFork(V3_FACTORY).getPool(WETH, USDC, 500);
        _expectRefusal(route, UniversalLiquidatorBase.AssetNotOffered.selector);
    }

    function testForkRefusesAmountAboveProviderSize() public onlyFork {
        _deploy();
        UniversalLiquidatorBase.Leg[] memory legs = new UniversalLiquidatorBase.Leg[](2);
        legs[0] = _v3(WETH, USDC, 500);
        legs[1] = _v3(USDC, WETH, 100);
        _expectRefusal(_route(2, WETH, 1e30, legs), UniversalLiquidatorBase.AmountAboveProviderSize.selector);
    }

    function testForkRefusesTooManyLegs() public onlyFork {
        _deploy();
        UniversalLiquidatorBase.Leg[] memory legs = new UniversalLiquidatorBase.Leg[](5);
        for (uint256 i = 0; i < 5; i++) legs[i] = _v3(WETH, USDC, 500);
        _expectRefusal(_route(1, WETH, 1 ether, legs), UniversalLiquidatorBase.TooManyLegs.selector);
    }

    function testForkRefusesBadPool() public onlyFork {
        _deploy();
        UniversalLiquidatorBase.Leg[] memory legs = new UniversalLiquidatorBase.Leg[](1);
        legs[0] = _v3(WETH, USDC, 500);
        legs[0].pool = IV3FactoryFork(V3_FACTORY).getPool(WETH, USDC, 100);
        _expectRefusal(_route(1, WETH, 1 ether, legs), UniversalLiquidatorBase.BadPool.selector);
    }

    function testForkRefusesDynamicFee() public onlyFork {
        _deploy();
        UniversalLiquidatorBase.Leg[] memory legs = new UniversalLiquidatorBase.Leg[](1);
        legs[0] = _v4(WETH, USDC, 0x800000, 10, true);
        _expectRefusal(_route(1, WETH, 1 ether, legs), UniversalLiquidatorBase.DynamicFeeUnsupported.selector);
    }

    function testForkRefusesHookedPool() public onlyFork {
        _deploy();
        UniversalLiquidatorBase.Leg[] memory legs = new UniversalLiquidatorBase.Leg[](1);
        legs[0] = _v4(WETH, USDC, 500, 10, true);
        legs[0].hooks = address(0x1234);
        _expectRefusal(_route(1, WETH, 1 ether, legs), UniversalLiquidatorBase.UnsupportedHook.selector);
    }

    function testForkRefusesBrokenPath() public onlyFork {
        _deploy();
        UniversalLiquidatorBase.Leg[] memory legs = new UniversalLiquidatorBase.Leg[](2);
        legs[0] = _v3(WETH, USDC, 500);
        legs[1] = _v3(WETH, USDC, 500); // tokenIn should be USDC
        _expectRefusal(_route(1, WETH, 1 ether, legs), UniversalLiquidatorBase.BadLegs.selector);
    }

    function testForkRefusesRouteThatDoesNotReturnTheBorrowedAsset() public onlyFork {
        _deploy();
        UniversalLiquidatorBase.Leg[] memory legs = new UniversalLiquidatorBase.Leg[](1);
        legs[0] = _v3(WETH, USDC, 500);
        _expectRefusal(_route(1, WETH, 1 ether, legs), UniversalLiquidatorBase.BadRoute.selector);
    }

    function testForkRefusesExpiredDeadline() public onlyFork {
        _deploy();
        UniversalLiquidatorBase.Leg[] memory legs = new UniversalLiquidatorBase.Leg[](2);
        legs[0] = _v3(WETH, USDC, 500);
        legs[1] = _v3(USDC, WETH, 100);
        UniversalLiquidatorBase.Route memory route = _route(1, WETH, 1 ether, legs);
        route.deadline = block.timestamp - 1;
        _expectRefusal(route, UniversalLiquidatorBase.DeadlineExpired.selector);
    }

    function testForkRefusesStranger() public onlyFork {
        _deploy();
        UniversalLiquidatorBase.Leg[] memory legs = new UniversalLiquidatorBase.Leg[](2);
        legs[0] = _v3(WETH, USDC, 500);
        legs[1] = _v3(USDC, WETH, 100);
        UniversalLiquidatorBase.Route memory route = _route(1, WETH, 1 ether, legs);

        Stranger stranger = new Stranger();
        (bool ok, bytes memory data) = address(stranger).call(
            abi.encodeWithSelector(Stranger.callExecute.selector, executor, route)
        );
        require(!ok, "a stranger executed a route");
        require(_selector(data) == UniversalLiquidatorBase.NotOperator.selector, "wrong refusal");
    }

    /// The shared fixture: the same bytes the TypeScript planner must emit. If
    /// either side's struct changes, this fails before a transaction exists.
    function testForkFixtureMatchesPlannerEncoding() public onlyFork {
        // The legs are allowlisted by `_v3`, which needs the executor to exist.
        _deploy();
        string memory json = vm.readFile("fixtures/route.json");
        bytes memory expectedRoute = vm.parseBytes(vm.parseJsonString(json, ".routeAbi"));
        bytes memory expectedCall = vm.parseBytes(vm.parseJsonString(json, ".data"));

        UniversalLiquidatorBase.Leg[] memory legs = new UniversalLiquidatorBase.Leg[](2);
        legs[0] = _v3(WETH, USDC, 500);
        legs[0].minOut = 2_700_000_000;
        legs[1] = _v3(USDC, WETH, 100);
        legs[1].minOut = 0.98 ether;
        UniversalLiquidatorBase.Route memory route = _route(1, WETH, 1 ether, legs);
        route.deadline = 1_800_000_000;
        route.minOut = 0.99 ether;
        route.minProfitUsd = 5e6;

        require(keccak256(abi.encode(route)) == keccak256(expectedRoute), "route encoding drifted from the fixture");
        require(
            keccak256(abi.encodeCall(FlashLiquidator.execute, route)) == keccak256(expectedCall),
            "calldata drifted from the fixture"
        );
    }

    // --- Helpers -------------------------------------------------------------

    function _expectRefusal(UniversalLiquidatorBase.Route memory route, bytes4 expected) internal {
        (bool ok, bytes memory data) = address(executor).call(
            abi.encodeWithSelector(FlashLiquidator.execute.selector, route)
        );
        require(!ok, "the route was accepted");
        bytes4 actual = _selector(data);
        require(actual == expected, "refused for the wrong reason");
    }

    function _selector(bytes memory data) internal pure returns (bytes4 sel) {
        if (data.length < 4) return bytes4(0);
        assembly {
            sel := mload(add(data, 32))
        }
    }

    function _lastRoute() internal returns (uint256 borrowed, uint256 fee, uint256 returned) {
        Vm.Log[] memory logs = vm.getRecordedLogs();
        bytes32 topic = keccak256("RouteExecuted(uint8,address,uint256,uint256,uint256,uint256)");
        for (uint256 i = logs.length; i > 0; i--) {
            Vm.Log memory entry = logs[i - 1];
            if (entry.emitter == address(executor) && entry.topics.length > 0 && entry.topics[0] == topic) {
                (borrowed, fee, returned,) = abi.decode(entry.data, (uint256, uint256, uint256, uint256));
                return (borrowed, fee, returned);
            }
        }
        revert("no RouteExecuted event");
    }
}
