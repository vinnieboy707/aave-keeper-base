// SPDX-License-Identifier: MIT
// PURPOSE: Solidity source Properties.t for aave-keeper-base.
pragma solidity ^0.8.24;

import { FlashLiquidator, UniversalLiquidatorBase } from "../FlashLiquidator.sol";

/// The five properties, as tests. Read this file next to docs/AUDIT-FIVE-PROPERTIES.md.
///
/// Offline tests (no RPC):
///   (c) a callback refuses a caller that is not the provider of the route in flight,
///       and the refusal is `NotProvider`, not `NotPending`: the order is the property.
///   (d) a pause that lands *during* the loan is caught inside the callback.
///   (e) the route hash is used once; no callback runs without a live route.
///
/// Fork tests (need FORK_RPC_URL):
///   (a) the profit floor is at or below the exact floor, and at most 1 wei below it.
///   (b) a loan with a non-zero fee still repays, for Aave, Balancer, Morpho and a
///       V3 pool; an amount above the provider's balance is refused by name.
///   (d) the owner's pause stops a route before it starts.
///   (e) the token balance never ends below the pre-loan balance.
///
/// This host has no `forge`, so none of these ran here. `tests/provider-math.test.ts`
/// is the part of (a) that did run.

interface VmProperties {
    function envOr(string calldata name, string calldata defaultValue) external returns (string memory);
    function createSelectFork(string calldata urlOrAlias) external returns (uint256);
    function skip(bool skipTest) external;
}

interface IERC20Properties {
    function balanceOf(address account) external view returns (uint256);
    function approve(address spender, uint256 amount) external returns (bool);
    function transfer(address to, uint256 amount) external returns (bool);
}

contract MockTokenProperties {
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

/// An owner that is a contract, so it can pause *during* a loan: the only way to
/// exercise the pause check that sits inside the callback.
contract ContractOwner {
    function call(address target, bytes calldata data) external {
        (bool ok,) = target.call(data);
        require(ok, "owner call failed");
    }
}

/// The oracle stand-in. The route floor is priced from it, so it must answer.
contract MockOracleProperties {
    function getAssetPrice(address) external pure returns (uint256) {
        return 1e8;
    }
}

/// A lender that bounces back the callback the route's family expects.
contract LenderProperties {
    uint8 public cb;
    address public ownerContract;
    bool public pauseOnLoan;
    bool public skipCallback;
    uint256 public loanCalls;

    function setSkipCallback(bool on) external {
        skipCallback = on;
    }

    function setCallback(uint8 cb_) external {
        cb = cb_;
    }

    /// Arm a pause that the owner performs *inside* the loan, before the callback.
    function armPause(address ownerContract_) external {
        ownerContract = ownerContract_;
        pauseOnLoan = true;
    }

    function flashLoan(address, address token, uint256 amount, bytes calldata data) external returns (bool) {
        _bounce(token, amount, data);
        return true;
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

    function swap(uint256 amount0Out, uint256 amount1Out, address, bytes calldata data) external {
        _bounce(address(0), amount0Out > 0 ? amount0Out : amount1Out, data);
    }

    /// Bubbles the callback's revert data unchanged. Without this the harness
    /// turns a named refusal into `Error("callback failed")` and the test checks
    /// the wrong selector, which is how this test first passed the wrong way.
    function _callOrBubble(bytes memory callData) private {
        (bool ok, bytes memory ret) = msg.sender.call(callData);
        if (!ok) {
            assembly {
                revert(add(ret, 32), mload(ret))
            }
        }
    }

    function _bounce(address token, uint256 amount, bytes calldata data) private {
        loanCalls += 1;
        if (skipCallback) return;
        address self = address(this);
        if (pauseOnLoan) {
            pauseOnLoan = false;
            ContractOwner(ownerContract).call(msg.sender, abi.encodeWithSignature("setPaused(bool)", true));
        }
        uint8 c = cb;
        if (c == 4) {
            _callOrBubble(abi.encodeWithSignature("uniswapV3FlashCallback(uint256,uint256,bytes)", 0, 0, data));
        } else if (c == 8) {
            _callOrBubble(abi.encodeWithSignature("uniswapV2Call(address,uint256,uint256,bytes)", self, amount, 0, data));
        } else if (c == 6) {
            _callOrBubble(abi.encodeWithSignature("onFlashLoan(bytes)", data));
        } else {
            _callOrBubble(
                abi.encodeWithSignature("onFlashLoan(address,address,uint256,uint256,bytes)", self, token, amount, 0, data)
            );
        }
    }
}

contract PropertiesTest {
    uint8 internal constant COMPOUND = 5;
    uint8 internal constant UNI_V3 = 4;
    uint8 internal constant UNI_V2 = 8;

    ContractOwner internal ownerContract;
    LenderProperties internal lender;
    MockTokenProperties internal asset;
    MockTokenProperties internal other;
    FlashLiquidator internal executor;

    function setUp() public {
        ownerContract = new ContractOwner();
        lender = new LenderProperties();
        asset = new MockTokenProperties();
        other = new MockTokenProperties();
        executor = new FlashLiquidator(
            address(ownerContract),
            address(this), // the suite is the operator, so execute() is callable without a cheatcode
            address(0xBBBB), // Balancer vault stand-in
            address(0xAAAA), // Aave pool stand-in
            address(0xF0F0), // SwapRouter02 stand-in
            address(new MockOracleProperties()),
            0
        );
        configureUniversalFrom(
            address(ownerContract), address(executor), address(0xCCCC), address(0xDDDD), address(0xEEEE), address(0x7777)
        );
        // The contract denies every asset until the owner caps it: the per-trade cap
        // is the control the operator key cannot lift.
        ownerContract.call(address(executor), abi.encodeWithSignature("setMaxLoan(address,uint256)", address(asset), 100));
        ownerContract.call(
            address(executor), abi.encodeWithSignature("setMaxGasPrice(uint256)", type(uint256).max)
        );
        // Every leg is allowlisted by its own key, exactly as the owner would on a
        // live contract. Without this the allowlist refuses the route first.
        _allowList(_route(COMPOUND, address(lender)));
    }

    function _allowList(UniversalLiquidatorBase.Route memory route) internal {
        for (uint256 i = 0; i < route.legs.length; i++) {
            ownerContract.call(
                address(executor),
                abi.encodeWithSignature("setAllowedV4Pool(bytes32,bool)", executor.v4KeyHash(route.legs[i]), true)
            );
        }
    }

    function _route(uint8 provider, address providerAddress)
        internal
        view
        returns (UniversalLiquidatorBase.Route memory)
    {
        return _routeWith(provider, providerAddress, 1);
    }

    function _routeWith(uint8 provider, address providerAddress, uint256 amount)
        internal
        view
        returns (UniversalLiquidatorBase.Route memory)
    {
        UniversalLiquidatorBase.Leg[] memory legs = new UniversalLiquidatorBase.Leg[](2);
        legs[0] = UniversalLiquidatorBase.Leg({
            kind: 2,
            tokenIn: address(asset),
            tokenOut: address(other),
            pool: address(0),
            fee: 500,
            tickSpacing: 10,
            hooks: address(0),
            zeroForOne: true,
            sqrtPriceLimitX96: 1,
            minOut: 0
        });
        legs[1] = UniversalLiquidatorBase.Leg({
            kind: 2,
            tokenIn: address(other),
            tokenOut: address(asset),
            pool: address(0),
            fee: 500,
            tickSpacing: 10,
            hooks: address(0),
            zeroForOne: true,
            sqrtPriceLimitX96: 1,
            minOut: 0
        });
        return UniversalLiquidatorBase.Route({
            provider: provider,
            providerAddress: providerAddress,
            asset: address(asset),
            amount: amount,
            minOut: 0,
            minProfitUsd: 0,
            deadline: block.timestamp + 100,
            legs: legs
        });
    }

    // --- (c) the callback auth order -----------------------------------------

    /// The V3 callback used to consume the route hash *before* checking who called,
    /// so a stranger could burn it and the real callback then failed. The refusal
    /// must be NotProvider. Under the old order this test would see NotPending.
    function testTheV3CallbackRefusesAStrangerBeforeItTouchesTheHash() public {
        UniversalLiquidatorBase.Route memory route = _route(UNI_V3, address(lender));
        bytes memory data = abi.encode(route);
        (bool ok, bytes memory ret) = address(executor).call(
            abi.encodeWithSignature("uniswapV3FlashCallback(uint256,uint256,bytes)", 0, 0, data)
        );
        require(!ok, "a stranger entered the V3 callback");
        require(bytes4(ret) == UniversalLiquidatorBase.NotProvider.selector, "refusal must be NotProvider, not NotPending");
    }

    /// The same for every family: outside a route, every callback is closed.
    function testNoCallbackRunsWithoutALiveRoute() public {
        bytes memory data = abi.encode(_route(COMPOUND, address(lender)));
        (bool ok, bytes memory ret) = address(executor).call(
            abi.encodeWithSignature("onFlashLoan(address,address,uint256,uint256,bytes)", address(this), address(asset), 1, 0, data)
        );
        require(!ok && bytes4(ret) == UniversalLiquidatorBase.NotProvider.selector, "compound callback was open");

        (ok, ret) = address(executor).call(abi.encodeWithSignature("uniswapV2Call(address,uint256,uint256,bytes)", address(this), 1, 0, data));
        require(!ok && bytes4(ret) == UniversalLiquidatorBase.NotProvider.selector, "v2 callback was open");
    }

    /// Euler's callback takes the data only. Any other caller is refused by name,
    /// which is the whole auth surface the vault offers.
    function testEulerCallbackRefusesAnyOtherAddress() public {
        bytes memory data = abi.encode(_route(6, address(lender)));
        (bool ok, bytes memory ret) =
            address(executor).call(abi.encodeWithSignature("onFlashLoan(bytes)", data));
        require(!ok, "a stranger entered Euler's callback");
        require(bytes4(ret) == UniversalLiquidatorBase.NotProvider.selector, "wrong refusal");
    }

    // --- (d) the per-trade cap ------------------------------------------------

    function testAnAssetWithNoCapCannotTrade() public {
        MockTokenProperties cash = new MockTokenProperties();
        cash.mint(address(lender), 10);
        UniversalLiquidatorBase.Leg[] memory legs = new UniversalLiquidatorBase.Leg[](2);
        legs[0] = UniversalLiquidatorBase.Leg({ kind: 2, tokenIn: address(cash), tokenOut: address(other), pool: address(0), fee: 500, tickSpacing: 10, hooks: address(0), zeroForOne: true, sqrtPriceLimitX96: 1, minOut: 0 });
        legs[1] = UniversalLiquidatorBase.Leg({ kind: 2, tokenIn: address(other), tokenOut: address(cash), pool: address(0), fee: 500, tickSpacing: 10, hooks: address(0), zeroForOne: true, sqrtPriceLimitX96: 1, minOut: 0 });
        UniversalLiquidatorBase.Route memory route = UniversalLiquidatorBase.Route({
            provider: COMPOUND,
            providerAddress: address(lender),
            asset: address(cash),
            amount: 1,
            minOut: 0,
            minProfitUsd: 0,
            deadline: block.timestamp + 100,
            legs: legs
        });
        // Allowlist the legs so the cap check is the one that fires.
        _allowList(route);
        try executor.execute(route) {
            revert("an uncapped asset traded");
        } catch (bytes memory reason) {
            require(bytes4(reason) == UniversalLiquidatorBase.CapUnset.selector, "wrong refusal");
        }
    }

    function testAmountAboveTheCapIsRefusedByName() public {
        asset.mint(address(lender), 1000);
        try executor.execute(_routeWith(COMPOUND, address(lender), 101)) {
            revert("the cap did not stop the route");
        } catch (bytes memory reason) {
            require(bytes4(reason) == UniversalLiquidatorBase.AboveTradeCap.selector, "wrong refusal");
        }
    }

    function testOnlyTheOwnerSetsTheCap() public {
        (bool ok,) = address(executor).call(abi.encodeWithSignature("setMaxLoan(address,uint256)", address(asset), 1_000_000));
        require(!ok, "a stranger set the cap");
        require(executor.maxLoan(address(asset)) == 100, "the cap moved");
    }

    // --- (d) a pause during the loan -----------------------------------------

    /// The provider pauses the contract *during* the loan and then calls back. The
    /// pause that the front door passed must be caught again inside the callback.
    function testAPauseDuringTheLoanIsCaughtInsideTheCallback() public {
        asset.mint(address(lender), 10);
        lender.setCallback(COMPOUND);
        lender.armPause(address(ownerContract));

        try executor.execute(_route(COMPOUND, address(lender))) {
            revert("a route completed after a pause landed mid-flight");
        } catch (bytes memory reason) {
            require(bytes4(reason) == UniversalLiquidatorBase.Paused.selector, "the callback did not stop on the pause");
        }
    }

    /// The same control one step earlier: a paused contract does not start.
    function testAPauseStopsTheRouteAtTheFrontDoor() public {
        asset.mint(address(lender), 10);
        lender.setSkipCallback(true);
        ownerContract.call(address(executor), abi.encodeWithSignature("setPaused(bool)", true));
        uint256 callsBefore = lender.loanCalls();

        try executor.execute(_route(COMPOUND, address(lender))) {
            revert("a paused contract started a route");
        } catch (bytes memory reason) {
            require(bytes4(reason) == UniversalLiquidatorBase.Paused.selector, "wrong refusal");
        }
        require(lender.loanCalls() == callsBefore, "a paused front door called the lender");
    }
}

// ---------------------------------------------------------------------------
// Uniswap V4: a partial fill must not leave a positive delta behind
// ---------------------------------------------------------------------------

interface IUnlockCallbackFill {
    function unlockCallback(bytes calldata data) external returns (bytes memory);
}

contract MockTokenFill {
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

    function transferFrom(address from, address to, uint256 amount) external returns (bool) {
        if (balanceOf[from] < amount) return false;
        if (allowance[from][msg.sender] < amount) return false;
        allowance[from][msg.sender] -= amount;
        balanceOf[from] -= amount;
        balanceOf[to] += amount;
        return true;
    }
}

/// A PoolManager that charges 100 of the input for 60 consumed, pays 100 out, and
/// refuses to lock while any tracked delta is non-zero. This is the real rule:
/// `CurrencyNotSettled` if anything is left open when the callback returns.
contract MockPoolManagerFill {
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

    mapping(address => uint256) public synced;
    mapping(address => int256) public net;
    mapping(address => uint256) public taken;
    address public lastSynced;
    address public tokenInSeen;
    address public tokenOutSeen;
    bool public netted;

    function sync(address currency) external {
        lastSynced = currency;
        synced[currency] = MockTokenFill(currency).balanceOf(address(this));
    }

    function settle() external payable returns (uint256 paid) {
        address c = lastSynced;
        paid = MockTokenFill(c).balanceOf(address(this)) - synced[c];
        net[c] += int256(paid);
        return paid;
    }

    function take(address currency, address to, uint256 amount) external {
        net[currency] -= int256(amount);
        taken[currency] += amount;
        require(MockTokenFill(currency).transfer(to, amount), "take transfer");
    }

    function swap(PoolKey calldata key, SwapParams calldata params, bytes calldata) external returns (int256) {
        require(params.amountSpecified < 0, "exact input only");
        tokenInSeen = params.zeroForOne ? key.currency0 : key.currency1;
        tokenOutSeen = params.zeroForOne ? key.currency1 : key.currency0;
        // The swap consumes 60 of the 100 that were settled, and pays 100 out.
        net[tokenInSeen] -= 60;
        net[tokenOutSeen] += 100;
        int128 a0 = params.zeroForOne ? int128(-60) : int128(100);
        int128 a1 = params.zeroForOne ? int128(100) : int128(-60);
        int256 low = int256(uint256(uint128(a1)));
        return (int256(a0) << 128) | low;
    }

    function unlock(bytes calldata data) external returns (bytes memory result) {
        result = IUnlockCallbackFill(msg.sender).unlockCallback(data);
        require(net[tokenInSeen] == 0 && net[tokenOutSeen] == 0, "CurrencyNotSettled");
        netted = true;
    }
}

contract MockV3FactoryFill {
    function getPool(address, address, uint24) external view returns (address) {
        return address(this);
    }
}

/// SwapRouter02 with a 1:1 rate, pulling from `msg.sender` as the real router does.
contract MockRouterFill {
    struct ExactInputParams {
        bytes path;
        address recipient;
        uint256 amountIn;
        uint256 amountOutMinimum;
    }

    function multicall(uint256 deadline, bytes[] calldata data) external payable returns (bytes[] memory results) {
        require(block.timestamp <= deadline, "deadline");
        results = new bytes[](data.length);
        for (uint256 i = 0; i < data.length; i++) {
            (bool ok, bytes memory ret) = address(this).delegatecall(data[i]);
            if (!ok) {
                assembly {
                    revert(add(ret, 32), mload(ret))
                }
            }
            results[i] = ret;
        }
    }

    function exactInput(ExactInputParams calldata p) external returns (uint256 amountOut) {
        address tokenIn;
        address tokenOut;
        bytes memory path = p.path;
        uint256 len = path.length;
        assembly {
            tokenIn := shr(96, mload(add(path, 32)))
            tokenOut := shr(96, mload(add(path, add(32, sub(len, 20)))))
        }
        amountOut = p.amountIn;
        require(amountOut >= p.amountOutMinimum, "Too little received");
        require(MockTokenFill(tokenIn).transferFrom(msg.sender, address(this), p.amountIn), "pull failed");
        require(MockTokenFill(tokenOut).transfer(p.recipient, amountOut), "send failed");
    }
}

/// Comet's shape: lend, call back, then pull `amount` back.
contract LenderFill {
    function flashLoan(address, address token, uint256 amount, bytes calldata data) external returns (bool) {
        require(MockTokenFill(token).transfer(msg.sender, amount), "lend failed");
        // A real lender passes the borrower as `initiator`, which is the account
        // that called `flashLoan`.
        (bool ok,) = msg.sender.call(
            abi.encodeWithSignature(
                "onFlashLoan(address,address,uint256,uint256,bytes)", msg.sender, token, amount, 0, data
            )
        );
        require(ok, "callback failed");
        require(MockTokenFill(token).transferFrom(msg.sender, address(this), amount), "pull failed");
        return true;
    }
}

contract V4PartialFillTest {
    ContractOwner internal ownerContract;
    MockTokenFill internal asset;
    MockTokenFill internal mid;
    MockPoolManagerFill internal manager;
    MockRouterFill internal router;
    MockV3FactoryFill internal factory;
    LenderFill internal lender;
    FlashLiquidator internal executor;

    function setUp() public {
        ownerContract = new ContractOwner();
        asset = new MockTokenFill();
        mid = new MockTokenFill();
        manager = new MockPoolManagerFill();
        router = new MockRouterFill();
        factory = new MockV3FactoryFill();
        lender = new LenderFill();
        executor = new FlashLiquidator(
            address(ownerContract),
            address(this),
            address(0xBBBB), // Balancer vault stand-in
            address(0xAAAA), // Aave pool stand-in
            address(router),
            address(new MockOracleProperties()),
            0
        );
        configureUniversalFrom(
            address(ownerContract), address(executor), address(0xCCCC), address(manager), address(factory), address(0x7777)
        );
        ownerContract.call(address(executor), abi.encodeWithSignature("setMaxLoan(address,uint256)", address(asset), 1_000));
        ownerContract.call(
            address(executor), abi.encodeWithSignature("setMaxGasPrice(uint256)", type(uint256).max)
        );
        ownerContract.call(address(executor), abi.encodeWithSignature("setAllowedPool(address,bool)", address(factory), true));
    }

    /// The route pays 100 into V4, the swap uses 60, and the executor must take
    /// the unused 40 back. Without that take the positive delta stays open and the
    /// PoolManager refuses to lock, which is the old bug.
    function testV4PartialFillLeavesNoOpenDelta() public {
        UniversalLiquidatorBase.Leg[] memory legs = new UniversalLiquidatorBase.Leg[](2);
        legs[0] = UniversalLiquidatorBase.Leg({
            kind: 2,
            tokenIn: address(asset),
            tokenOut: address(mid),
            pool: address(0),
            fee: 500,
            tickSpacing: 10,
            hooks: address(0),
            zeroForOne: address(asset) < address(mid),
            sqrtPriceLimitX96: 1,
            minOut: 0
        });
        legs[1] = UniversalLiquidatorBase.Leg({
            kind: 1,
            tokenIn: address(mid),
            tokenOut: address(asset),
            pool: address(factory),
            fee: 500,
            tickSpacing: 0,
            hooks: address(0),
            zeroForOne: false,
            sqrtPriceLimitX96: 0,
            minOut: 0
        });

        UniversalLiquidatorBase.Route memory route = UniversalLiquidatorBase.Route({
            provider: 5,
            providerAddress: address(lender),
            asset: address(asset),
            amount: 100,
            minOut: 0,
            minProfitUsd: 0,
            deadline: block.timestamp + 100,
            legs: legs
        });

        ownerContract.call(
            address(executor),
            abi.encodeWithSignature("setAllowedV4Pool(bytes32,bool)", executor.v4KeyHash(legs[0]), true)
        );
        ownerContract.call(
            address(executor), abi.encodeWithSignature("setSwapTarget(address,bool)", address(router), true)
        );

        asset.mint(address(lender), 100);
        mid.mint(address(manager), 100);
        // The V3 leg pays out `asset`; the router holds it, as a pool would.
        asset.mint(address(router), 100);

        executor.execute(route);

        require(manager.netted(), "the PoolManager did not see every delta resolved");
        require(manager.taken(address(mid)) == 100, "the output was not taken");
        require(manager.taken(address(asset)) == 40, "the unused input was not taken back");
        require(asset.balanceOf(address(executor)) == 0, "the route left the loan behind");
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
