// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

// Arbitrum One fork proof for `liquidateRoute`: the flash loan comes from the
// real Arbitrum Balancer V2 Vault (provider 2), the seized collateral is
// swapped back to the debt asset through the real Arbitrum Uniswap V3
// SwapRouter02 on the real WETH/USDC 500 pool, and the profit is paid to the
// owner. Only the Aave Pool is a local mock, because a liquidatable position
// cannot be created on a fork.
//
//   FORK_RPC_URL_ARBITRUM=https://arb1.arbitrum.io/rpc \
//     forge test --match-path contracts/test/UniversalLiquidationArbitrum.fork.t.sol
//
// Without `FORK_RPC_URL_ARBITRUM` the test is skipped, never passed.

import { FlashLiquidator, UniversalLiquidatorBase, IAavePoolRoute } from "../FlashLiquidator.sol";

interface IERC20A {
    function balanceOf(address) external view returns (uint256);
    function allowance(address, address) external view returns (uint256);
    function transfer(address, uint256) external returns (bool);
    function transferFrom(address, address, uint256) external returns (bool);
}

interface VmForkArb {
    function envOr(string calldata name, string calldata defaultValue) external view returns (string memory);
    function skip(bool skipTest) external;
    function createSelectFork(string calldata urlOrAlias) external returns (uint256);
    function prank(address msgSender) external;
    function deal(address account, uint256 newBalance) external;
    function recordLogs() external;
    function getRecordedLogs() external returns (Log[] memory);

    struct Log {
        bytes32[] topics;
        bytes data;
        address emitter;
    }
}

/// The owner must not be the operator, so the suite owns through a forwarder.
contract ForkOwnerArb {
    function call(address target, bytes calldata data) external {
        (bool ok,) = target.call(data);
        require(ok, "owner call failed");
    }
}

/// A mock oracle that prices every asset at 1 USD; the floor is off.
contract ForkOracleArb {
    function getAssetPrice(address) external pure returns (uint256) {
        return 1e18;
    }
}

interface IWETHArb is IERC20A {
    function deposit() external payable;
}

/// The swap target for the lender proofs: pulls the input token and pays a set
/// amount of the output token, so the round trip is exact for zero and positive net.
contract ForkMockRouterArb {
    struct ExactInputParams {
        bytes path;
        address recipient;
        uint256 amountIn;
        uint256 amountOutMinimum;
    }

    address internal immutable WETH;
    mapping(address => uint256) public payout;

    constructor(address weth_) {
        WETH = weth_;
    }

    receive() external payable {}

    function wrapAll() external {
        IWETHArb(WETH).deposit{value: address(this).balance}();
    }

    function setPayout(address token, uint256 amount) external {
        payout[token] = amount;
    }

    function multicall(uint256, bytes[] calldata calls) external returns (bytes[] memory results) {
        results = new bytes[](calls.length);
        for (uint256 i = 0; i < calls.length; i++) {
            require(
                bytes4(calls[i]) == bytes4(keccak256("exactInput((bytes,address,uint256,uint256))")),
                "mock router: not exactInput"
            );
            ExactInputParams memory p = abi.decode(calls[i][4:], (ExactInputParams));
            bytes memory path = p.path;
            address tokenIn = address(bytes20(path));
            bytes memory tail = new bytes(20);
            for (uint256 j = 0; j < 20; j++) {
                tail[j] = path[path.length - 20 + j];
            }
            address tokenOut = address(bytes20(tail));
            require(IERC20A(tokenIn).transferFrom(msg.sender, address(this), p.amountIn), "mock router: pull failed");
            uint256 out = payout[tokenOut];
            require(out > 0, "mock router: no payout");
            require(IERC20A(tokenOut).transfer(msg.sender, out), "mock router: pay failed");
        }
    }
}

/// Aave Pool stand-in: pulls the covered debt from the caller and hands over
/// `seized` collateral, exactly like `liquidationCall(..., false)`.
contract ForkMockPoolArb {
    uint256 public seized;
    bool public called;
    address public lastUser;
    uint256 public lastDebtToCover;
    bool public lastReceiveAToken;

    uint256 public healthFactor = 9e17;

    function setSeized(uint256 amount) external {
        seized = amount;
    }

    function getUserAccountData(address)
        external
        view
        returns (uint256, uint256, uint256, uint256, uint256, uint256)
    {
        return (0, 0, 0, 0, 0, healthFactor);
    }

    function liquidationCall(
        address collateralAsset,
        address debtAsset,
        address user,
        uint256 debtToCover,
        bool receiveAToken
    ) external {
        require(IERC20A(debtAsset).transferFrom(msg.sender, address(this), debtToCover), "pull debt");
        require(IERC20A(collateralAsset).transfer(msg.sender, seized), "send collateral");
        called = true;
        lastUser = user;
        lastDebtToCover = debtToCover;
        lastReceiveAToken = receiveAToken;
    }
}

contract UniversalLiquidationArbitrumForkTest {
    VmForkArb internal constant vm = VmForkArb(address(uint160(uint256(keccak256("hevm cheat code")))));

    address internal constant AAVE_POOL = 0x794a61358D6845594F94dc1DB02A252b5b4814aD;
    address internal constant BALANCER_VAULT = 0xBA12222222228d8Ba445958a75a0704d566BF2C8;
    address internal constant SWAP_ROUTER = 0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45;
    address internal constant AAVE_ORACLE = 0xb56c2F0B653B2e0b10C9b928C8580Ac5Df02C7C7;
    address internal constant V3_FACTORY = 0x1F98431c8aD98523631AE4a59f267346ea31F984;
    address internal constant WETH = 0x82aF49447D8a07e3bd95BD0d56f35241523fBab1;
    address internal constant USDC = 0xaf88d065e77c8cC2239327C5EDb3A432268e5831;
    address internal constant USDC_WETH_500 = 0xC6962004f452bE9203591991D15f6b388e09E8D0;
    address internal constant MORPHO = 0x6c247b1F6182318877311737BaC0844bAa518F5e;
    address internal constant V4_POOL_MANAGER = 0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32;

    modifier onlyFork() {
        string memory url = vm.envOr("FORK_RPC_URL_ARBITRUM", string(""));
        if (bytes(url).length == 0) {
            vm.skip(true);
            return;
        }
        vm.createSelectFork(url);
        require(block.chainid == 42161, "FORK_RPC_URL_ARBITRUM is not an Arbitrum fork");
        _;
    }

    function testForkLiquidateRouteRealBalancerLoanAndV3SwapArbitrum() public onlyFork {
        ForkMockPoolArb mockPool = new ForkMockPoolArb();
        FlashLiquidator flash = new FlashLiquidator(
            address(this), address(0x0B0B), BALANCER_VAULT, address(mockPool), SWAP_ROUTER, AAVE_ORACLE, 10
        );
        uint8[] memory ids = new uint8[](1);
        ids[0] = 2; // Balancer V2 is enabled on this chain
        flash.configureUniversal(
            UniversalLiquidatorBase.ChainSettings({
                morpho: MORPHO,
                poolManager: V4_POOL_MANAGER,
                v3Factory: V3_FACTORY,
                weth: WETH,
                swapFee: 500,
                providers: ids
            })
        );
        flash.setMaxGasPrice(50 gwei);
        flash.setMaxLoan(WETH, 100e18);
        flash.setMaxLoan(USDC, 1_000_000e6);
        flash.setAllowedPool(USDC_WETH_500, true);

        // Fund the mock Pool with real USDC taken from the aUSDC reserve, which
        // is where Aave V3 keeps the reserve's available liquidity.
        IAavePoolRoute.ReserveData memory reserve = IAavePoolRoute(AAVE_POOL).getReserveData(USDC);
        require(reserve.aTokenAddress != address(0), "no aUSDC");
        vm.prank(reserve.aTokenAddress);
        require(IERC20A(USDC).transfer(address(mockPool), 100_000e6), "fund mock pool");
        // 3,300 USDC seized against a 1 WETH debt (~3,000 USD) leaves a bonus.
        mockPool.setSeized(3_300e6);

        UniversalLiquidatorBase.Leg[] memory legs = new UniversalLiquidatorBase.Leg[](1);
        legs[0] = UniversalLiquidatorBase.Leg({
            kind: 1, // V3 leg
            tokenIn: USDC,
            tokenOut: WETH,
            pool: USDC_WETH_500,
            fee: 500,
            tickSpacing: 10,
            hooks: address(0),
            zeroForOne: false,
            sqrtPriceLimitX96: 0,
            minOut: 0
        });
        UniversalLiquidatorBase.LiquidationRoute memory r = UniversalLiquidatorBase.LiquidationRoute({
            provider: 2,
            providerAddress: address(0),
            collateralAsset: USDC,
            debtAsset: WETH,
            user: address(0xA11CE),
            debtToCover: 1e18,
            minProfit: 0,
            deadline: block.timestamp + 300,
            legs: legs
        });

        uint256 ownerBefore = IERC20A(WETH).balanceOf(address(this));
        uint256 vaultBefore = IERC20A(WETH).balanceOf(BALANCER_VAULT);

        flash.liquidateRoute(r);

        uint256 profit = IERC20A(WETH).balanceOf(address(this)) - ownerBefore;
        require(profit > 0, "no profit paid to the owner");
        require(IERC20A(WETH).balanceOf(BALANCER_VAULT) == vaultBefore, "vault not made whole");
        require(IERC20A(WETH).balanceOf(address(flash)) == 0, "WETH left in the contract");
        require(flash.pending() == bytes32(0), "pending not cleared");
        require(mockPool.called(), "pool not called");
        require(mockPool.lastDebtToCover() == 1e18, "wrong cover");
        require(!mockPool.lastReceiveAToken(), "receiveAToken must be false");
        require(IERC20A(WETH).allowance(address(flash), address(mockPool)) == 0, "debt allowance left");
        require(IERC20A(USDC).allowance(address(flash), SWAP_ROUTER) == 0, "collateral allowance left");
    }

    // --- Arbitrum lender proofs for the two confirmed venue addresses --------

    ForkOwnerArb internal arbOwner;
    ForkOracleArb internal arbOracle;
    ForkMockRouterArb internal arbRouter;
    FlashLiquidator internal arbExecutor;

    function _setUpLenderProof() internal {
        arbOwner = new ForkOwnerArb();
        arbOracle = new ForkOracleArb();
        arbRouter = new ForkMockRouterArb(WETH);
        arbExecutor = new FlashLiquidator(
            address(arbOwner), address(this), BALANCER_VAULT, AAVE_POOL, address(arbRouter), address(arbOracle), 0
        );
        uint8[] memory ids = new uint8[](7);
        ids[0] = 1;
        ids[1] = 2;
        ids[2] = 3;
        ids[3] = 4;
        ids[4] = 12;
        ids[5] = 13;
        ids[6] = 14;
        UniversalLiquidatorBase.ChainSettings memory settings = UniversalLiquidatorBase.ChainSettings({
            morpho: MORPHO,
            poolManager: V4_POOL_MANAGER,
            v3Factory: V3_FACTORY,
            weth: WETH,
            swapFee: 500,
            providers: ids
        });
        (bool ok,) = address(arbOwner).call(
            abi.encodeWithSignature(
                "call(address,bytes)",
                address(arbExecutor),
                abi.encodeWithSignature("configureUniversal((address,address,address,address,uint24,uint8[]))", settings)
            )
        );
        require(ok, "configureUniversal failed");
        _ownerLender(abi.encodeWithSignature("setMaxLoan(address,uint256)", WETH, 100 ether));
        _ownerLender(abi.encodeWithSignature("setMaxGasPrice(uint256)", type(uint256).max));
        _ownerLender(abi.encodeWithSignature("setAllowedPool(address,bool)", USDC_WETH_500, true));

        vm.deal(address(arbRouter), 100 ether);
        arbRouter.wrapAll();
        IAavePoolRoute.ReserveData memory reserve = IAavePoolRoute(AAVE_POOL).getReserveData(USDC);
        vm.prank(reserve.aTokenAddress);
        require(IERC20A(USDC).transfer(address(arbRouter), 100_000e6), "seed USDC failed");
    }

    function _ownerLender(bytes memory data) internal {
        (bool ok,) = address(arbOwner).call(abi.encodeWithSignature("call(address,bytes)", address(arbExecutor), data));
        require(ok, "owner call failed");
    }

    function _lenderRoute(uint8 provider, address asset, uint256 amount)
        internal
        view
        returns (UniversalLiquidatorBase.Route memory)
    {
        UniversalLiquidatorBase.Leg[] memory legs = new UniversalLiquidatorBase.Leg[](2);
        legs[0] = UniversalLiquidatorBase.Leg({
            kind: 1,
            tokenIn: WETH,
            tokenOut: USDC,
            pool: USDC_WETH_500,
            fee: 500,
            tickSpacing: 0,
            hooks: address(0),
            zeroForOne: true,
            sqrtPriceLimitX96: 0,
            minOut: 0
        });
        legs[1] = UniversalLiquidatorBase.Leg({
            kind: 1,
            tokenIn: USDC,
            tokenOut: WETH,
            pool: USDC_WETH_500,
            fee: 500,
            tickSpacing: 0,
            hooks: address(0),
            zeroForOne: false,
            sqrtPriceLimitX96: 0,
            minOut: 0
        });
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

    function _runLenderBoth(uint8 provider, address providerContract) internal {
        require(IERC20A(WETH).balanceOf(address(arbExecutor)) == 0, "executor starts with a balance");
        arbRouter.setPayout(USDC, 1_000e6);

        // Zero net: the round trip returns exactly the borrowed principal.
        arbRouter.setPayout(WETH, 1 ether);
        _executeLender(provider, providerContract, 0);

        // Positive net: the same route returns 0.01 WETH more; the owner receives it.
        arbRouter.setPayout(WETH, 1 ether + 0.01 ether);
        _executeLender(provider, providerContract, 0.01 ether);
    }

    function _executeLender(uint8 provider, address providerContract, uint256 expectedProfit) internal {
        uint256 ownerBefore = IERC20A(WETH).balanceOf(address(arbOwner));
        vm.recordLogs();
        arbExecutor.execute(_lenderRoute(provider, WETH, 1 ether));
        VmForkArb.Log[] memory logs = vm.getRecordedLogs();
        bytes32 topic = keccak256("RouteExecuted(uint8,address,uint256,uint256,uint256,uint256)");
        bool found;
        uint256 borrowed;
        uint256 fee;
        uint256 returned;
        uint256 profit;
        for (uint256 i = logs.length; i > 0; i--) {
            VmForkArb.Log memory entry = logs[i - 1];
            if (entry.emitter == address(arbExecutor) && entry.topics.length > 0 && entry.topics[0] == topic) {
                (borrowed, fee, returned, profit) = abi.decode(entry.data, (uint256, uint256, uint256, uint256));
                found = true;
                break;
            }
        }
        require(found, "no RouteExecuted event");
        require(borrowed == 1 ether, "wrong borrowed amount");
        require(fee == 0, "wrong fee");
        require(returned == 1 ether + expectedProfit, "wrong final swap output");
        require(profit == expectedProfit, "wrong profit");
        require(
            IERC20A(WETH).balanceOf(address(arbOwner)) == ownerBefore + expectedProfit,
            "profit did not reach the cold owner exactly"
        );
        require(IERC20A(WETH).balanceOf(address(arbExecutor)) == 0, "tokens stuck in the executor");
        if (provider == 3) {
            require(IERC20A(WETH).allowance(address(arbExecutor), providerContract) == 0, "a Morpho allowance outlived the loan");
        }
    }

    /// Provider 3, the confirmed Arbitrum Morpho Blue address, lends WETH and is
    /// repaid by its `transferFrom` pull in the same transaction.
    function testForkMorphoBlueArbitrumZeroAndPositive() public onlyFork {
        _setUpLenderProof();
        _runLenderBoth(3, MORPHO);
    }

    /// Provider 14, the confirmed Arbitrum Uniswap V4 PoolManager address, lends
    /// WETH through `unlock` and is settled to zero before the same transaction ends.
    function testForkUniswapV4ArbitrumZeroAndPositive() public onlyFork {
        _setUpLenderProof();
        _runLenderBoth(14, V4_POOL_MANAGER);
    }
}
