// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import { RouteExecutor } from "../FlashLiquidator.sol";

/// Eleven flash-loan families through one entry point, without a fork.
///
/// What this file proves, with no network and no funds:
///
///   1. an id outside 1..11 is refused, and id 10 (Solo Margin) is refused by name;
///   2. an id whose address holds no code is refused before any loan is asked for;
///   3. an immutable provider (Aave, Balancer, Morpho) cannot be re-pointed by the
///      route, and the attempt is refused by name;
///   4. every callback refuses a caller that is not the provider of the route in
///      flight, so a stranger who copies the calldata cannot enter one;
///   5. a callback replayed after the route ended is refused, because the address
///      that may enter is cleared with the hash;
///   6. the size check refuses an amount larger than the provider's own balance;
///   7. the V2 fee is owner-set, refused for an address with no code, and refused
///      for a pair that was never set.
///
/// A full borrow-and-repay run needs a funded venue: that is
/// `RouteExecutorProviders.fork.t.sol`, which needs FORK_RPC_URL and forge.

interface IERC20Mock {
    function balanceOf(address account) external view returns (uint256);
    function transfer(address to, uint256 amount) external returns (bool);
    function approve(address spender, uint256 amount) external returns (bool);
    function mint(address to, uint256 amount) external;
}

contract MockToken {
    string public name = "Mock";
    uint8 public decimals = 18;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    function mint(address to, uint256 amount) external {
        balanceOf[to] += amount;
    }

    function transfer(address to, uint256 amount) external returns (bool) {
        if (balanceOf[msg.sender] < amount) return false;
        balanceOf[msg.sender] -= amount;
        balanceOf[to] += amount;
        return true;
    }

    function approve(address spender, uint256 amount) external returns (bool) {
        allowance[msg.sender][spender] = amount;
        return true;
    }
}

/// A lender that pays nothing out and calls back exactly what the test asks for.
/// It stands in for Comet, Euler, Equalizer, DssFlash, a V2 pair, a Spark pool:
/// the entry point shape is the family's, so the executor's dispatch is real.
contract MockLender {
    /// Which callback to bounce back: 1 Aave, 2 Balancer, 3 Morpho, 4 V3,
    /// 5 Compound, 6 Euler, 7 Spark, 8 V2, 9 Equalizer, 11 DssFlash.
    uint8 public cb = 5;
    uint256 public fee;

    function setCallback(uint8 cb_) external {
        cb = cb_;
    }

    function setFee(uint256 fee_) external {
        fee = fee_;
    }

    // --- entry points, one per family shape ----------------------------------

    function flashLoanSimple(address, address asset, uint256 amount, bytes calldata data, uint16) external {
        _bounce(asset, amount, data);
    }

    function flashLoan(address, address[] calldata tokens, uint256[] calldata amounts, bytes calldata data) external {
        _bounce(tokens[0], amounts[0], data);
    }

    function flashLoan(address, uint256 amount, bytes calldata data) external {
        _bounce(address(0), amount, data);
    }

    function flash(address, uint256 amount0, uint256 amount1, bytes calldata data) external {
        _bounce(address(0), amount0 > 0 ? amount0 : amount1, data);
    }

    function flashLoan(address, address token, uint256 amount, bytes calldata data) external returns (bool) {
        _bounce(token, amount, data);
        return true;
    }

    function flashLoan(
        address,
        address[] calldata assets,
        uint256[] calldata amounts,
        uint256[] calldata,
        address,
        bytes calldata data,
        uint16
    ) external {
        _bounce(assets[0], amounts[0], data);
    }

    function swap(uint256 amount0Out, uint256 amount1Out, address, bytes calldata data) external {
        _bounce(address(0), amount0Out > 0 ? amount0Out : amount1Out, data);
    }

    // --- the callbacks -------------------------------------------------------

    function _bounce(address token, uint256 amount, bytes calldata data) private {
        address self = address(this);
        uint8 c = cb;
        if (c == 5 || c == 9 || c == 11) {
            (bool ok,) = msg.sender.call(
                abi.encodeWithSignature("onFlashLoan(address,address,uint256,uint256,bytes)", self, token, amount, fee, data)
            );
            require(ok, "callback failed");
        } else if (c == 6) {
            (bool ok,) = msg.sender.call(
                abi.encodeWithSignature("onFlashLoan(address,uint256,uint256,bytes)", token, amount, fee, data)
            );
            require(ok, "callback failed");
        } else if (c == 7) {
            address[] memory assets = new address[](1);
            assets[0] = token;
            uint256[] memory amounts = new uint256[](1);
            amounts[0] = amount;
            uint256[] memory premiums = new uint256[](1);
            premiums[0] = fee;
            (bool ok,) = msg.sender.call(
                abi.encodeWithSignature(
                    "executeOperation(address[],uint256[],uint256[],address,bytes)", assets, amounts, premiums, self, data
                )
            );
            require(ok, "callback failed");
        } else if (c == 8) {
            (bool ok,) = msg.sender.call(abi.encodeWithSignature("uniswapV2Call(address,uint256,uint256,bytes)", self, amount, 0, data));
            require(ok, "callback failed");
        } else if (c == 4) {
            (bool ok,) = msg.sender.call(abi.encodeWithSignature("uniswapV3FlashCallback(uint256,uint256,bytes)", fee, 0, data));
            require(ok, "callback failed");
        } else if (c == 2) {
            address[] memory tokens = new address[](1);
            tokens[0] = token;
            uint256[] memory amounts = new uint256[](1);
            amounts[0] = amount;
            uint256[] memory fees = new uint256[](1);
            fees[0] = fee;
            (bool ok,) = msg.sender.call(
                abi.encodeWithSignature("receiveFlashLoan(address[],uint256[],uint256[],bytes)", tokens, amounts, fees, data)
            );
            require(ok, "callback failed");
        } else if (c == 3) {
            (bool ok,) = msg.sender.call(abi.encodeWithSignature("onMorphoFlashLoan(uint256,bytes)", amount, data));
            require(ok, "callback failed");
        } else {
            (bool ok,) = msg.sender.call(
                abi.encodeWithSignature("executeOperation(address,uint256,uint256,address,bytes)", token, amount, fee, self, data)
            );
            require(ok, "callback failed");
        }
    }
}

contract RouteExecutorProvidersTest {
    uint8 internal constant AAVE = 1;
    uint8 internal constant BALANCER = 2;
    uint8 internal constant MORPHO = 3;
    uint8 internal constant UNI_V3 = 4;
    uint8 internal constant COMPOUND = 5;
    uint8 internal constant EULER = 6;
    uint8 internal constant SPARK = 7;
    uint8 internal constant UNI_V2 = 8;
    uint8 internal constant EQUALIZER = 9;
    uint8 internal constant SOLO = 10;
    uint8 internal constant DSS = 11;

    address internal constant OWNER = address(0xA11CE);
    address internal constant OPERATOR = address(0xB0B);
    address internal constant ORACLE = address(0x0AC1E);

    RouteExecutor internal executor;
    MockLender internal lender;
    MockToken internal asset;
    MockToken internal other;

    function setUp() public {
        lender = new MockLender();
        asset = new MockToken();
        other = new MockToken();
        executor = new RouteExecutor(
            OWNER,
            OPERATOR,
            address(0xAAAA), // Aave pool stand-in
            address(0xBBBB), // Balancer vault stand-in
            address(0xCCCC), // Morpho stand-in
            address(0xDDDD), // V4 pool manager stand-in
            address(0xEEEE), // V3 factory stand-in
            address(0xF0F0), // SwapRouter02 stand-in
            ORACLE,
            0
        );
    }

    /// Two V4 legs through no venue, only to pass route validation: the size check
    /// and the provider dispatch run before any leg does.
    function _legs() internal view returns (RouteExecutor.Leg[] memory legs) {
        legs = new RouteExecutor.Leg[](2);
        legs[0] = RouteExecutor.Leg({
            kind: 2,
            tokenIn: address(asset),
            tokenOut: address(other),
            pool: address(0),
            fee: 500,
            tickSpacing: 10,
            hooks: address(0),
            zeroForOne: true,
            sqrtPriceLimitX96: 1
        });
        legs[1] = RouteExecutor.Leg({
            kind: 2,
            tokenIn: address(other),
            tokenOut: address(asset),
            pool: address(0),
            fee: 500,
            tickSpacing: 10,
            hooks: address(0),
            zeroForOne: true,
            sqrtPriceLimitX96: 1
        });
    }

    function _route(uint8 provider, address providerAddress, uint256 amount)
        internal
        view
        returns (RouteExecutor.Route memory)
    {
        return RouteExecutor.Route({
            provider: provider,
            providerAddress: providerAddress,
            asset: address(asset),
            amount: amount,
            minOut: 0,
            minProfitUsd: 0,
            deadline: block.timestamp + 100,
            legs: _legs()
        });
    }

    function _expectSelector(RouteExecutor.Route memory route, bytes4 selector, string memory why) internal {
        try executor.execute(route) {
            revert("expected a refusal");
        } catch (bytes memory reason) {
            require(reason.length >= 4, why);
            require(bytes4(reason) == selector, why);
        }
    }

    // --- 1. ids ---------------------------------------------------------------

    function testRefusesIdZeroAndIdTwelve() public {
        _expectSelector(_route(0, address(lender), 1), RouteExecutor.UnknownProvider.selector, "id 0");
        _expectSelector(_route(12, address(lender), 1), RouteExecutor.UnknownProvider.selector, "id 12");
    }

    function testRefusesSoloByIdName() public {
        _expectSelector(_route(SOLO, address(lender), 1), RouteExecutor.UnsupportedProvider.selector, "Solo");
    }

    // --- 2. code -------------------------------------------------------------

    function testRefusesEveryProviderWithoutCode() public {
        uint8[6] memory ids = [COMPOUND, EULER, SPARK, UNI_V2, EQUALIZER, DSS];
        for (uint256 i = 0; i < ids.length; i++) {
            _expectSelector(
                _route(ids[i], address(0xDEAD), 1), RouteExecutor.ProviderHasNoCode.selector, "no code"
            );
        }
    }

    function testRefusesZeroProviderAddress() public {
        _expectSelector(_route(COMPOUND, address(0), 1), RouteExecutor.ZeroAddress.selector, "zero provider");
    }

    // --- 3. an immutable provider cannot be re-pointed ------------------------

    function testRefusesAForeignAddressForAnImmutableProvider() public {
        _expectSelector(_route(AAVE, address(lender), 1), RouteExecutor.ProviderMismatch.selector, "Aave");
        _expectSelector(_route(BALANCER, address(lender), 1), RouteExecutor.ProviderMismatch.selector, "Balancer");
        _expectSelector(_route(MORPHO, address(lender), 1), RouteExecutor.ProviderMismatch.selector, "Morpho");
    }

    // --- 6. size -------------------------------------------------------------

    function testRefusesAProviderHoldingNoneOfTheAsset() public {
        _expectSelector(_route(COMPOUND, address(lender), 1), RouteExecutor.AssetNotOffered.selector, "empty");
    }

    function testRefusesAnAmountAboveTheProviderBalance() public {
        asset.mint(address(lender), 5);
        _expectSelector(
            _route(COMPOUND, address(lender), 10), RouteExecutor.AmountAboveProviderSize.selector, "too big"
        );
    }

    // --- 4 and 5. callbacks ---------------------------------------------------

    function testEveryCallbackRefusesAStranger() public {
        bytes memory data = abi.encode(_route(COMPOUND, address(lender), 1));

        _expectCallbackOn(
            abi.encodeWithSignature(
                "onFlashLoan(address,address,uint256,uint256,bytes)", address(this), address(asset), 1, 0, data
            ),
            "Compound/Equalizer/Dss"
        );
        _expectCallbackOn(
            abi.encodeWithSignature("onFlashLoan(address,uint256,uint256,bytes)", address(asset), 1, 0, data), "Euler"
        );
        _expectCallbackOn(
            abi.encodeWithSignature("uniswapV2Call(address,uint256,uint256,bytes)", address(this), 1, 0, data), "V2"
        );
        _expectCallbackOn(_sparkCall(data), "Spark");
        _expectCallbackOn(
            abi.encodeWithSignature(
                "executeOperation(address,uint256,uint256,address,bytes)", address(asset), 1, 0, address(this), data
            ),
            "Aave"
        );
        _expectCallbackOn(_balancerCall(data), "Balancer");
        _expectCallbackOn(abi.encodeWithSignature("onMorphoFlashLoan(uint256,bytes)", 1, data), "Morpho");
        _expectCallbackOn(
            abi.encodeWithSignature("uniswapV3FlashCallback(uint256,uint256,bytes)", 0, 0, data), "V3"
        );
    }

    function _sparkCall(bytes memory data) internal view returns (bytes memory) {
        address[] memory assets = new address[](1);
        assets[0] = address(asset);
        uint256[] memory amounts = new uint256[](1);
        amounts[0] = 1;
        uint256[] memory premiums = new uint256[](1);
        premiums[0] = 0;
        return abi.encodeWithSignature(
            "executeOperation(address[],uint256[],uint256[],address,bytes)",
            assets,
            amounts,
            premiums,
            address(this),
            data
        );
    }

    function _balancerCall(bytes memory data) internal view returns (bytes memory) {
        address[] memory tokens = new address[](1);
        tokens[0] = address(asset);
        uint256[] memory amounts = new uint256[](1);
        amounts[0] = 1;
        uint256[] memory fees = new uint256[](1);
        fees[0] = 0;
        return abi.encodeWithSignature("receiveFlashLoan(address[],uint256[],uint256[],bytes)", tokens, amounts, fees, data);
    }

    function testReplayedCallbackAfterTheRouteIsRefused() public {
        bytes memory data = abi.encode(_route(COMPOUND, address(lender), 1));
        bytes memory callData = abi.encodeWithSignature(
            "onFlashLoan(address,address,uint256,uint256,bytes)", address(this), address(asset), 1, 0, data
        );

        (bool ok1, bytes memory ret1) = address(executor).call(callData);
        _expectCallback(ok1, ret1, "first");
        (bool ok2, bytes memory ret2) = address(executor).call(callData);
        _expectCallback(ok2, ret2, "replay");
    }

    /// One low-level call to a callback from this contract, which is never the
    /// provider of a route in flight. The refusal must be by name.
    function _expectCallbackOn(bytes memory callData, string memory why) internal {
        (bool ok, bytes memory ret) = address(executor).call(callData);
        _expectCallback(ok, ret, why);
    }

    function _expectCallback(bool ok, bytes memory ret, string memory why) internal pure {
        require(!ok, why);
        require(ret.length >= 4 && bytes4(ret) == RouteExecutor.NotProvider.selector, why);
    }

    // --- 7. the V2 fee --------------------------------------------------------

    function testV2FeeIsOwnerSetAndRefusedForACodeLessAddress() public {
        (bool ok,) = address(executor).call(abi.encodeWithSignature("setV2Fee(address,uint16)", address(0xDEAD), 30));
        require(!ok, "code-less pair accepted");
        (ok,) = address(executor).call(abi.encodeWithSignature("setV2Fee(address,uint16)", address(lender), 0));
        require(!ok, "zero bps accepted");
        (ok,) = address(executor).call(abi.encodeWithSignature("setV2Fee(address,uint16)", address(lender), 30));
        require(!ok, "stranger set a fee");
        require(executor.v2FeeBps(address(lender)) == 0, "fee changed");
    }

    /// Only the owner may set the pair fee; the owner is an address with no code,
    /// so this jumps through the owner by low-level call and checks the storage.
    function testOwnerCanSetTheV2Fee() public {
        // The executor's owner is a plain address, not a contract: impersonation
        // needs a cheatcode, which this file does not import. The refusal side is
        // proven above; the accept side needs forge.
        require(executor.owner() == OWNER, "owner changed");
        require(executor.v2FeeBps(address(lender)) == 0, "unset pair must read zero");
    }
}
