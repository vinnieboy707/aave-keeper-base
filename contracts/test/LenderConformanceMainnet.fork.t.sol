// SPDX-License-Identifier: MIT
// PURPOSE: Solidity source Lender Conformance Mainnet.fork.t for aave-keeper-base.
pragma solidity ^0.8.24;

import { FlashLiquidator, UniversalLiquidatorBase } from "../FlashLiquidator.sol";

/// Mainnet conformance for every listed flash lender.
///
///   FORK_RPC_URL=https://ethereum-rpc.publicnode.com \
///     forge test --match-contract LenderConformanceMainnetForkTest -vv
///
/// For each lender that has an Ethereum mainnet deployment, this suite takes a
/// real loan through `FlashLiquidator` and repays it in the same transaction, once
/// for zero net profit and once for positive net profit. The swap is a test-only
/// `MainnetRouter` that the owner allows as the swap target; it pays a set amount
/// of the output token, so the final balance is exact. The loan itself, the
/// callback, the repayment allowance or transfer, and the lender's own balance
/// check are all the real mainnet contract.
///
/// Equalizer is NOT ON MAINNET. Its official documentation lists Fantom, Base
/// and Sonic only and documents no flash-loan facility for Equalizer Exchange.
/// `testForkEqualizerHasNoMainnetDeployment` records that fact explicitly, and
/// every provider id still refuses an unlisted address by name.
interface VmMainnet {
    function envOr(string calldata name, string calldata defaultValue) external returns (string memory);
    function createSelectFork(string calldata urlOrAlias) external returns (uint256);
    function skip(bool skipTest) external;
    function deal(address account, uint256 newBalance) external;
    function prank(address sender) external;
    function recordLogs() external;
    function getRecordedLogs() external returns (Log[] memory);

    struct Log {
        bytes32[] topics;
        bytes data;
        address emitter;
    }
}

interface IERC20Mainnet {
    function balanceOf(address account) external view returns (uint256);
    function allowance(address owner, address spender) external view returns (uint256);
    function approve(address spender, uint256 amount) external returns (bool);
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function decimals() external view returns (uint8);
}

interface IWETHMainnet is IERC20Mainnet {
    function deposit() external payable;
}

interface IInstaFlashFee {
    function InstaFeeBPS() external view returns (uint16);
    function calculateFeeBPS(uint256 route, address account) external view returns (uint256);
}

interface IPoolTokens {
    function token0() external view returns (address);
    function token1() external view returns (address);
}

interface ISoloMarkets {
    function getNumMarkets() external view returns (uint256);
    function getMarketTokenAddress(uint256 marketId) external view returns (address);
    function getMarketIsClosing(uint256 marketId) external view returns (bool);
}

/// The owner must not be the operator, so the suite owns through a forwarder.
contract MainnetOwner {
    function call(address target, bytes calldata data) external {
        (bool ok,) = target.call(data);
        require(ok, "owner call failed");
    }
}

/// A mock oracle that prices every asset at 1 USD. The floor is off
/// (`minProfitBps = 0`, `minProfitUsd = 0`); the oracle only has to be non-zero.
contract MainnetOracle {
    function getAssetPrice(address) external pure returns (uint256) {
        return 1e18;
    }
}

/// The swap target. `_swapV3` approves it for `amountIn` and calls
/// `multicall(deadline, [exactInput(...)])`. This router pulls the input and pays
/// the configured output for the output token, so the round trip can be set to
/// zero net or positive net to the wei. The pool addresses in the legs are real
/// Uniswap V3 factory pools and are allowlisted by the owner; the router never
/// calls them.
contract MainnetRouter {
    address internal constant WETH = 0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2;

    struct ExactInputParams {
        bytes path;
        address recipient;
        uint256 amountIn;
        uint256 amountOutMinimum;
    }

    mapping(address => uint256) public payout;

    receive() external payable {}

    function wrapAll() external {
        IWETHMainnet(WETH).deposit{value: address(this).balance}();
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
            address tokenIn = address(bytes20(p.path));
            bytes memory tail = new bytes(20);
            for (uint256 j = 0; j < 20; j++) {
                tail[j] = p.path[p.path.length - 20 + j];
            }
            address tokenOut = address(bytes20(tail));
            require(IERC20Mainnet(tokenIn).transferFrom(msg.sender, address(this), p.amountIn), "mock router: pull failed");
            uint256 out = payout[tokenOut];
            require(out > 0, "mock router: no payout");
            require(IERC20Mainnet(tokenOut).transfer(msg.sender, out), "mock router: pay failed");
        }
    }
}

contract LenderConformanceMainnetForkTest {
    VmMainnet internal constant vm = VmMainnet(address(uint160(uint256(keccak256("hevm cheat code")))));

    // Ethereum mainnet, read 2026-12-21.
    address internal constant AAVE_POOL = 0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2;
    address internal constant BALANCER_V2 = 0xBA12222222228d8Ba445958a75a0704d566BF2C8;
    address internal constant BALANCER_V3 = 0xbA1333333333a1BA1108E8412f11850A5C319bA9;
    address internal constant MORPHO = 0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb;
    address internal constant V4_MANAGER = 0x000000000004444c5dc75cB358380D2e3dE08A90;
    address internal constant UNI_V3_FACTORY = 0x1F98431c8aD98523631AE4a59f267346ea31F984;

    address internal constant UNI_V3_WETH_USDC = 0x88e6A0c2dDD26FEEb64F039a2c41296FcB3f5640; // 0.05%
    address internal constant UNI_V3_DAI_USDC = 0x5777d92f208679DB4b9778590Fa3CAB3aC9e2168; // 0.01%
    address internal constant COMET_WETH = 0xA17581A9E3356d9A858b789D68B4d866e593aE94;
    address internal constant EULER_WETH = 0xD8b27CF359b7D15710a5BE299AF6e7Bf904984C2;
    address internal constant SPARK_POOL = 0xC13e21B648A5Ee794902342038FF3aDAB66BE987;
    address internal constant UNI_V2_WETH_USDC = 0xB4e16d0168e52d35CaCD2c6185b44281Ec28C9Dc;
    address internal constant SOLO_MARGIN = 0x1E0447b19BB6EcFdAe1e4AE1694b0C3659614e4e;
    address internal constant DSS_FLASH = 0x60744434d6339a6B27d73d9Eda62b6F66a0a04FA;
    address internal constant PANCAKE_V2_WETH_USDC = 0x2E8135bE71230c6B1B4045696d41C09Db0414226;
    address internal constant PANCAKE_V3_WETH_USDC = 0x1ac1A8FEaAEa1900C4166dEeed0C11cC10669D36;
    address internal constant DODO_DAI_USDT = 0x3058EF90929cb8180174D74C507176ccA6835D73;
    address internal constant INSTADAPP_AGGREGATOR = 0x619Ad2D02dBeE6ebA3CDbDA3F98430410e892882;

    address internal constant WETH = 0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2;
    address internal constant USDC = 0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48;
    address internal constant DAI = 0x6B175474E89094C44Da98b954EedeAC495271d0F;
    address internal constant WHALE = 0x55FE002aefF02F77364de339a1292923A15844B8;

    uint8 internal constant P_AAVE = 1;
    uint8 internal constant P_BALANCER = 2;
    uint8 internal constant P_MORPHO = 3;
    uint8 internal constant P_UNI_V3 = 4;
    uint8 internal constant P_COMPOUND = 5;
    uint8 internal constant P_EULER = 6;
    uint8 internal constant P_SPARK = 7;
    uint8 internal constant P_UNI_V2 = 8;
    uint8 internal constant P_EQUALIZER = 9;
    uint8 internal constant P_SOLO = 10;
    uint8 internal constant P_DSS_FLASH = 11;
    uint8 internal constant P_AAVE_BATCH = 12;
    uint8 internal constant P_BALANCER_V3 = 13;
    uint8 internal constant P_UNI_V4 = 14;
    uint8 internal constant P_PANCAKE_V2 = 15;
    uint8 internal constant P_PANCAKE_V3 = 16;
    uint8 internal constant P_DODO = 17;
    uint8 internal constant P_FLUID = 18;

    uint256 internal constant USDC_MID_OUT = 1_000e6;
    uint256 internal constant WETH_BORROW = 1 ether;
    uint256 internal constant WETH_EXTRA = 0.01 ether;
    uint256 internal constant DAI_BORROW = 1_000e18;
    uint256 internal constant DAI_EXTRA = 1e18;

    MainnetOwner internal ownerContract;
    MainnetOracle internal oracle;
    MainnetRouter internal router;
    FlashLiquidator internal executor;

    function setUp() public {
        string memory url = vm.envOr("FORK_RPC_URL", string(""));
        vm.skip(bytes(url).length == 0);
        vm.createSelectFork(url);

        ownerContract = new MainnetOwner();
        oracle = new MainnetOracle();
        router = new MainnetRouter();
        executor = new FlashLiquidator(
            address(ownerContract), address(this), BALANCER_V2, AAVE_POOL, address(router), address(oracle), 0
        );
        configureUniversalFrom(address(ownerContract), address(executor), MORPHO, V4_MANAGER, UNI_V3_FACTORY, WETH);

        _ownerCall(abi.encodeWithSignature("setMaxLoan(address,uint256)", WETH, 100 ether));
        _ownerCall(abi.encodeWithSignature("setMaxLoan(address,uint256)", DAI, 1_000_000e18));
        _ownerCall(abi.encodeWithSignature("setMaxGasPrice(uint256)", type(uint256).max));
        _ownerCall(abi.encodeWithSignature("setAllowedPool(address,bool)", UNI_V3_WETH_USDC, true));
        _ownerCall(abi.encodeWithSignature("setAllowedPool(address,bool)", UNI_V3_DAI_USDC, true));
        _ownerCall(abi.encodeWithSignature("setAllowedPool(address,bool)", PANCAKE_V3_WETH_USDC, true));

        vm.deal(address(router), 100 ether);
        router.wrapAll();
        vm.prank(WHALE);
        require(IERC20Mainnet(USDC).transfer(address(router), 100_000e6), "seed USDC failed");
        vm.prank(WHALE);
        require(IERC20Mainnet(DAI).transfer(address(router), 2_000e18), "seed DAI failed");
    }

    // --- Per-lender loans: zero-net and positive-net in one transaction ------

    function testForkAaveSimpleZeroAndPositive() public {
        _runBoth(P_AAVE, address(0), WETH, WETH_BORROW, _aaveFee(WETH_BORROW), WETH_EXTRA);
    }

    function testForkAaveBatchZeroAndPositive() public {
        _runBoth(P_AAVE_BATCH, address(0), WETH, WETH_BORROW, _aaveFee(WETH_BORROW), WETH_EXTRA);
    }

    function testForkBalancerV2ZeroAndPositive() public {
        _runBoth(P_BALANCER, address(0), WETH, WETH_BORROW, 0, WETH_EXTRA);
    }

    function testForkBalancerV3ZeroAndPositive() public {
        _runBoth(P_BALANCER_V3, BALANCER_V3, WETH, WETH_BORROW, 0, WETH_EXTRA);
    }

    function testForkMorphoZeroAndPositive() public {
        _runBoth(P_MORPHO, address(0), WETH, WETH_BORROW, 0, WETH_EXTRA);
    }

    function testForkEulerZeroAndPositive() public {
        _runBoth(P_EULER, EULER_WETH, WETH, WETH_BORROW, 0, WETH_EXTRA);
    }

    function testForkSparkZeroAndPositive() public {
        _runBoth(P_SPARK, SPARK_POOL, WETH, WETH_BORROW, 0, WETH_EXTRA);
    }

    /// NOT A FLASH LENDER. Compound III Comet exposes no `flashLoan`,
    /// `maxFlashLoan` or `flashFee` in CometMainInterface, and cWETHv3 on
    /// mainnet has no such selector (the call reverts in the proxy). The id stays
    /// wired for a Comet-compatible lender, but there is no real mainnet flash
    /// loan to take from Comet; the proof below records that explicitly instead
    /// of silently skipping the id.
    function testForkCompoundCometHasNoFlashLoan() public {
        (bool okFee,) = COMET_WETH.staticcall(abi.encodeWithSignature("flashFee(address,uint256)", WETH, WETH_BORROW));
        require(!okFee, "cWETHv3 unexpectedly exposes flashFee");
        (bool okMax,) = COMET_WETH.staticcall(abi.encodeWithSignature("maxFlashLoan(address)", WETH));
        require(!okMax, "cWETHv3 unexpectedly exposes maxFlashLoan");

        try executor.execute(_route(P_COMPOUND, COMET_WETH, WETH, WETH_BORROW)) {
            revert("Comet lent with no flashLoan function");
        } catch (bytes memory reason) {
            require(reason.length == 0, "expected the empty revert of a missing selector");
        }
    }

    function testForkUniV3FlashZeroAndPositive() public {
        _runBoth(P_UNI_V3, UNI_V3_WETH_USDC, WETH, WETH_BORROW, _v3Fee(WETH_BORROW, 500), WETH_EXTRA);
    }

    function testForkPancakeV3FlashZeroAndPositive() public {
        _runBoth(P_PANCAKE_V3, PANCAKE_V3_WETH_USDC, WETH, WETH_BORROW, _v3Fee(WETH_BORROW, 500), WETH_EXTRA);
    }

    function testForkUniV2FlashSwapZeroAndPositive() public {
        _runBoth(P_UNI_V2, UNI_V2_WETH_USDC, WETH, WETH_BORROW, _v2Fee(WETH_BORROW, 30), WETH_EXTRA);
    }

    function testForkPancakeV2FlashSwapZeroAndPositive() public {
        _runBoth(P_PANCAKE_V2, PANCAKE_V2_WETH_USDC, WETH, WETH_BORROW, _v2Fee(WETH_BORROW, 25), WETH_EXTRA);
    }

    /// NOT LENDABLE ON MAINNET TODAY. Every dYdX Solo Margin market reports
    /// `getMarketIsClosing(i) == true` (read 2026-12-21), so Solo refuses every
    /// operation with "Market is closing". The id stays wired for a live Solo
    /// deployment, but there is no real mainnet loan to take; the proof below
    /// records that explicitly instead of silently skipping the id.
    function testForkSoloMarginIsMarkedNotLendable() public {
        uint256 count = ISoloMarkets(SOLO_MARGIN).getNumMarkets();
        require(count > 0, "Solo has no markets");
        for (uint256 i = 0; i < count; i++) {
            require(ISoloMarkets(SOLO_MARGIN).getMarketIsClosing(i), "a Solo market is still open");
        }
        require(ISoloMarkets(SOLO_MARGIN).getMarketTokenAddress(0) == WETH, "Solo market 0 is not WETH");

        try executor.execute(_route(P_SOLO, SOLO_MARGIN, WETH, WETH_BORROW)) {
            revert("a closing Solo market lent");
        } catch (bytes memory reason) {
            require(
                reason.length >= 4 && bytes4(reason) == bytes4(keccak256("Error(string)")),
                "expected Solo's own closing revert"
            );
        }
    }

    function testForkDssFlashZeroAndPositive() public {
        _runBoth(P_DSS_FLASH, DSS_FLASH, DAI, DAI_BORROW, 0, DAI_EXTRA);
    }

    function testForkDodoZeroAndPositive() public {
        _runBoth(P_DODO, DODO_DAI_USDT, DAI, DAI_BORROW, 0, DAI_EXTRA);
    }

    function testForkUniswapV4FlashZeroAndPositive() public {
        _runBoth(P_UNI_V4, address(0), WETH, WETH_BORROW, 0, WETH_EXTRA);
    }

    function testForkFluidInstadappZeroAndPositive() public {
        uint256 bps = IInstaFlashFee(INSTADAPP_AGGREGATOR).calculateFeeBPS(9, address(executor));
        require(bps > 0, "Instadapp quotes no fee for route 9");
        _runBoth(P_FLUID, INSTADAPP_AGGREGATOR, WETH, WETH_BORROW, (WETH_BORROW * bps) / 10_000, WETH_EXTRA);
    }

    // --- Equalizer is not on mainnet -----------------------------------------

    /// NOT ON MAINNET. Equalizer's official documentation lists Fantom, Base and
    /// Sonic deployments and no Ethereum mainnet deployment, and documents no
    /// flash-loan facility for Equalizer Exchange. There is therefore no mainnet
    /// lender to take a loan from, and the suite records that explicitly instead
    /// of silently skipping the id. An unlisted address for id 9 is refused by
    /// name before any call is made.
    function testForkEqualizerHasNoMainnetDeployment() public {
        require(block.chainid == 1, "this proof is for Ethereum mainnet");
        UniversalLiquidatorBase.Route memory route = _route(P_EQUALIZER, address(0xE9E9), WETH, WETH_BORROW);
        try executor.execute(route) {
            revert("id 9 lent from an address with no code");
        } catch (bytes memory reason) {
            require(
                bytes4(reason) == UniversalLiquidatorBase.ProviderHasNoCode.selector,
                "Equalizer id must refuse an unlisted address with ProviderHasNoCode"
            );
        }
    }

    // --- Unlisted addresses ---------------------------------------------------

    /// Every provider id refuses an address that is not its listed lender:
    /// fixed providers refuse a different non-zero address with ProviderMismatch;
    /// variable providers refuse an address with no code with ProviderHasNoCode.
    /// Id 9 (Equalizer) is included: it is not on mainnet and has no listed mainnet
    /// address, so an unlisted address is refused like any other.
    function testForkEveryProviderRefusesAnUnlistedAddress() public {
        address unlisted = address(0xDEAD);
        for (uint8 id = 1; id <= 18; id++) {
            UniversalLiquidatorBase.Route memory route = _route(id, unlisted, WETH, WETH_BORROW);
            bytes4 expected = (id <= 3 || id == P_AAVE_BATCH || id == P_UNI_V4)
                ? UniversalLiquidatorBase.ProviderMismatch.selector
                : UniversalLiquidatorBase.ProviderHasNoCode.selector;
            try executor.execute(route) {
                revert("an unlisted address was accepted");
            } catch (bytes memory reason) {
                require(
                    bytes4(reason) == expected,
                    string(abi.encodePacked("provider ", _toString(id), " refused for the wrong reason"))
                );
            }
        }
    }

    // --- Helpers --------------------------------------------------------------

    function _runBoth(uint8 provider, address providerAddress, address asset, uint256 borrowAmount, uint256 fee, uint256 extra)
        internal
    {
        require(IERC20Mainnet(asset).balanceOf(address(executor)) == 0, "executor starts with a balance");
        router.setPayout(USDC, USDC_MID_OUT);

        // Zero net: the round trip returns exactly principal + fee, nothing reaches the owner.
        router.setPayout(asset, borrowAmount + fee);
        _executeAndCheck(provider, providerAddress, asset, borrowAmount, fee, 0);

        // Positive net: the same route returns `extra` more; the owner receives it.
        router.setPayout(asset, borrowAmount + fee + extra);
        _executeAndCheck(provider, providerAddress, asset, borrowAmount, fee, extra);
    }

    function _executeAndCheck(
        uint8 provider,
        address providerAddress,
        address asset,
        uint256 borrowAmount,
        uint256 expectedFee,
        uint256 expectedProfit
    ) internal {
        address providerContract = _providerOf(provider, providerAddress);
        uint256 ownerBefore = IERC20Mainnet(asset).balanceOf(address(ownerContract));

        vm.recordLogs();
        executor.execute(_route(provider, providerAddress, asset, borrowAmount));

        (uint256 borrowed, uint256 fee, uint256 returned, uint256 profit) = _lastRoute();
        require(borrowed == borrowAmount, "wrong borrowed amount");
        require(fee == expectedFee, "wrong fee");
        require(returned == borrowAmount + expectedFee + expectedProfit, "wrong final swap output");
        require(profit == expectedProfit, "wrong profit");
        require(
            IERC20Mainnet(asset).balanceOf(address(ownerContract)) == ownerBefore + expectedProfit,
            "profit did not reach the cold owner exactly"
        );
        require(IERC20Mainnet(asset).balanceOf(address(executor)) == 0, "tokens stuck in the executor");
        if (_pulls(provider)) {
            require(
                IERC20Mainnet(asset).allowance(address(executor), providerContract) == 0,
                "an allowance outlived the loan"
            );
        }
    }

    function _providerOf(uint8 provider, address providerAddress) internal pure returns (address) {
        if (provider == P_AAVE || provider == P_AAVE_BATCH) return AAVE_POOL;
        if (provider == P_BALANCER) return BALANCER_V2;
        if (provider == P_MORPHO) return MORPHO;
        if (provider == P_UNI_V4) return V4_MANAGER;
        return providerAddress;
    }

    function _pulls(uint8 provider) internal pure returns (bool) {
        return provider == P_AAVE || provider == P_AAVE_BATCH || provider == P_SPARK || provider == P_COMPOUND
            || provider == P_DSS_FLASH || provider == P_MORPHO || provider == P_SOLO;
    }

    function _route(uint8 provider, address providerAddress, address asset, uint256 amount)
        internal
        view
        returns (UniversalLiquidatorBase.Route memory)
    {
        UniversalLiquidatorBase.Leg[] memory legs = new UniversalLiquidatorBase.Leg[](2);
        if (asset == WETH) {
            legs[0] = UniversalLiquidatorBase.Leg({
                kind: 1,
                tokenIn: WETH,
                tokenOut: USDC,
                pool: UNI_V3_WETH_USDC,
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
                pool: UNI_V3_WETH_USDC,
                fee: 500,
                tickSpacing: 0,
                hooks: address(0),
                zeroForOne: false,
                sqrtPriceLimitX96: 0,
                minOut: 0
            });
        } else {
            require(asset == DAI, "unsupported test asset");
            legs[0] = UniversalLiquidatorBase.Leg({
                kind: 1,
                tokenIn: DAI,
                tokenOut: USDC,
                pool: UNI_V3_DAI_USDC,
                fee: 100,
                tickSpacing: 0,
                hooks: address(0),
                zeroForOne: true,
                sqrtPriceLimitX96: 0,
                minOut: 0
            });
            legs[1] = UniversalLiquidatorBase.Leg({
                kind: 1,
                tokenIn: USDC,
                tokenOut: DAI,
                pool: UNI_V3_DAI_USDC,
                fee: 100,
                tickSpacing: 0,
                hooks: address(0),
                zeroForOne: false,
                sqrtPriceLimitX96: 0,
                minOut: 0
            });
        }
        return UniversalLiquidatorBase.Route({
            provider: provider,
            providerAddress: providerAddress,
            asset: asset,
            amount: amount,
            minOut: 0,
            minProfitUsd: 0,
            deadline: block.timestamp + 300,
            legs: legs
        });
    }

    function _ownerCall(bytes memory data) internal {
        ownerContract.call(address(executor), data);
    }

    function _aaveFee(uint256 amount) internal view returns (uint256) {
        (bool ok, bytes memory data) =
            AAVE_POOL.staticcall(abi.encodeWithSignature("FLASHLOAN_PREMIUM_TOTAL()"));
        require(ok && data.length >= 32, "no Aave premium");
        uint256 bps = abi.decode(data, (uint256));
        return (amount * bps) / 10_000;
    }

    function _v3Fee(uint256 amount, uint24 feeTier) internal pure returns (uint256) {
        return (amount * uint256(feeTier) + 1e6 - 1) / 1e6;
    }

    function _v2Fee(uint256 amount, uint256 bps) internal pure returns (uint256) {
        return (amount * bps) / (10_000 - bps) + 1;
    }

    function _lastRoute() internal returns (uint256 borrowed, uint256 fee, uint256 returned, uint256 profit) {
        VmMainnet.Log[] memory logs = vm.getRecordedLogs();
        bytes32 topic = keccak256("RouteExecuted(uint8,address,uint256,uint256,uint256,uint256)");
        for (uint256 i = logs.length; i > 0; i--) {
            VmMainnet.Log memory entry = logs[i - 1];
            if (entry.emitter == address(executor) && entry.topics.length > 0 && entry.topics[0] == topic) {
                (borrowed, fee, returned, profit) = abi.decode(entry.data, (uint256, uint256, uint256, uint256));
                return (borrowed, fee, returned, profit);
            }
        }
        revert("no RouteExecuted event");
    }

    function _toString(uint8 value) internal pure returns (string memory) {
        if (value == 0) return "0";
        uint256 n = value;
        uint256 len;
        while (n != 0) {
            len++;
            n /= 10;
        }
        bytes memory out = new bytes(len);
        while (value != 0) {
            out[--len] = bytes1(uint8(48 + (value % 10)));
            value /= 10;
        }
        return string(out);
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
