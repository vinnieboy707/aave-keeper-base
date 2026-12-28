// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

// Unit tests for the universal `liquidateRoute` entry point: an Aave
// liquidation funded by any enabled provider, with the seized collateral
// swapped back to the debt asset through V3 or V4 legs. Every guard is
// exercised with the exact error selector. No fork is needed: the lenders,
// Pool, router and V4 PoolManager are local mocks that behave like the real
// contracts where the contract reads them.

import {
    FlashLiquidator,
    UniversalLiquidatorBase,
    IAavePoolRoute,
    IUniswapV4PoolManagerRoute
} from "../FlashLiquidator.sol";

interface IULTok {
    function balanceOf(address) external view returns (uint256);
    function allowance(address, address) external view returns (uint256);
    function approve(address, uint256) external returns (bool);
    function transfer(address, uint256) external returns (bool);
    function transferFrom(address, address, uint256) external returns (bool);
}

contract ULTstTok {
    uint8 public decimals = 18;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    function mint(address to, uint256 amount) external {
        balanceOf[to] += amount;
    }

    function approve(address spender, uint256 amount) external returns (bool) {
        allowance[msg.sender][spender] = amount;
        return true;
    }

    function transfer(address to, uint256 amount) external returns (bool) {
        require(balanceOf[msg.sender] >= amount, "INSUFFICIENT_BALANCE");
        balanceOf[msg.sender] -= amount;
        balanceOf[to] += amount;
        return true;
    }

    function transferFrom(address from, address to, uint256 amount) external returns (bool) {
        require(balanceOf[from] >= amount, "INSUFFICIENT_BALANCE");
        require(allowance[from][msg.sender] >= amount, "INSUFFICIENT_ALLOWANCE");
        allowance[from][msg.sender] -= amount;
        balanceOf[from] -= amount;
        balanceOf[to] += amount;
        return true;
    }
}

/// WETH stand-in: withdraw burns the caller's tokens and sends native ETH.
contract ULTWeth is ULTstTok {
    function withdraw(uint256 amount) external {
        require(balanceOf[msg.sender] >= amount, "INSUFFICIENT_BALANCE");
        balanceOf[msg.sender] -= amount;
        payable(msg.sender).transfer(amount);
    }
}

contract ULTOracle {
    mapping(address => uint256) public price;

    function setPrice(address asset, uint256 price8) external {
        price[asset] = price8;
    }

    function getAssetPrice(address asset) external view returns (uint256) {
        return price[asset];
    }
}

/// SwapRouter02 stand-in: `multicall` delegatecalls `exactInput`, which pulls
/// `amountIn` of the first path token and pays `out = pulled * rateNum / rateDen`
/// of the last one. `lastPath` and `lastFee` let a test see what was encoded.
contract ULTRouter {
    struct ExactInputParams {
        bytes path;
        address recipient;
        uint256 amountIn;
        uint256 amountOutMinimum;
    }

    uint256 public rateNum = 1;
    uint256 public rateDen = 1;
    bytes public lastPath;
    uint24 public lastFee;
    uint256 public lastAmountOutMinimum;
    bool public skipsMinimum;

    function setSkipsMinimum(bool value) external {
        skipsMinimum = value;
    }

    function setRate(uint256 num, uint256 den) external {
        rateNum = num;
        rateDen = den;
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

    function exactInput(ExactInputParams calldata p) external returns (uint256 out) {
        bytes memory path = p.path;
        require(path.length == 43, "bad path");
        address tokenIn;
        address tokenOut;
        uint24 fee;
        assembly {
            tokenIn := shr(96, mload(add(path, 32)))
            fee := shr(232, mload(add(path, 52)))
            tokenOut := shr(96, mload(add(path, add(32, sub(mload(path), 20)))))
        }
        lastPath = path;
        lastFee = fee;
        lastAmountOutMinimum = p.amountOutMinimum;
        require(IULTok(tokenIn).transferFrom(msg.sender, address(this), p.amountIn), "pull failed");
        out = (p.amountIn * rateNum) / rateDen;
        if (!skipsMinimum) require(out >= p.amountOutMinimum, "Too little received");
        require(IULTok(tokenOut).transfer(p.recipient, out), "send failed");
    }
}

contract ULTFactory {
    mapping(bytes32 => address) private pools;

    function setPool(address a, address b, uint24 fee, address pool) external {
        pools[keccak256(abi.encode(a, b, fee))] = pool;
        pools[keccak256(abi.encode(b, a, fee))] = pool;
    }

    function getPool(address a, address b, uint24 fee) external view returns (address) {
        return pools[keccak256(abi.encode(a, b, fee))];
    }
}

/// Balancer V2 Vault stand-in: lends, calls back, then demands repayment.
contract ULTVault {
    uint256 public fee;
    bool public mangleAmount;
    bool public dropFees;

    function setFee(uint256 fee_) external {
        fee = fee_;
    }

    function setMangleAmount(bool on) external {
        mangleAmount = on;
    }

    function setDropFees(bool on) external {
        dropFees = on;
    }

    function flashLoan(address recipient, address[] calldata tokens, uint256[] calldata amounts, bytes calldata userData)
        external
    {
        require(tokens.length == 1 && amounts.length == 1, "ONE_TOKEN");
        uint256 before = IULTok(tokens[0]).balanceOf(address(this));
        uint256[] memory fees = new uint256[](dropFees ? 0 : 1);
        if (!dropFees) fees[0] = fee;
        uint256[] memory reported = new uint256[](1);
        reported[0] = amounts[0] + (mangleAmount ? 1 : 0);
        require(IULTok(tokens[0]).transfer(recipient, amounts[0]), "lend");
        (bool ok,) = recipient.call(
            abi.encodeWithSignature("receiveFlashLoan(address[],uint256[],uint256[],bytes)", tokens, reported, fees, userData)
        );
        if (!ok) {
            assembly {
                returndatacopy(0, 0, returndatasize())
                revert(0, returndatasize())
            }
        }
        require(IULTok(tokens[0]).balanceOf(address(this)) >= before, "LOAN_NOT_REPAID");
    }
}

/// Aave V3 Pool stand-in. `liquidationCall` takes `min(debtToCover, cap)` debt
/// from the caller and hands over `seized` collateral. `flashLoanSimple` lends
/// the debt asset, calls `executeOperation` and pulls `amount + premium` back,
/// the way the real Pool does for its pull-style repayment.
contract ULTPool {
    uint256 public seized;
    uint256 public cap = type(uint256).max;
    uint256 public premium;
    bool public called;
    address public lastUser;
    uint256 public lastDebtToCover;
    bool public lastReceiveAToken;
    address public reenterTarget;
    bytes public reenterData;
    bool public reenterAttempted;
    bytes4 public reenterSelector;
    bool public revertAboveSet;
    uint256 public maxSingle;
    /// Aave health factor, 1e18 = 1.00. Default is unhealthy; tests set it to
    /// 1.00 or above to prove the early revert.
    uint256 public healthFactor = 9e17;

    function setSeized(uint256 amount) external {
        seized = amount;
    }

    function setHealthFactor(uint256 hf) external {
        healthFactor = hf;
    }

    function getUserAccountData(address)
        external
        view
        returns (uint256, uint256, uint256, uint256, uint256, uint256)
    {
        return (0, 0, 0, 0, 0, healthFactor);
    }

    function setCap(uint256 cap_) external {
        cap = cap_;
    }

    function setPremium(uint256 premium_) external {
        premium = premium_;
    }

    function setReenter(address target, bytes calldata data) external {
        reenterTarget = target;
        reenterData = data;
    }

    function setRevertAbove(uint256 amount) external {
        revertAboveSet = true;
        maxSingle = amount;
    }

    function liquidationCall(
        address collateralAsset,
        address debtAsset,
        address user,
        uint256 debtToCover,
        bool receiveAToken
    ) external {
        if (revertAboveSet && debtToCover > maxSingle) revert("TOO_MUCH_DEBT");
        uint256 take = debtToCover > cap ? cap : debtToCover;
        require(IULTok(debtAsset).transferFrom(msg.sender, address(this), take), "pull debt");
        require(IULTok(collateralAsset).transfer(msg.sender, seized), "send collateral");
        called = true;
        lastUser = user;
        lastDebtToCover = take;
        lastReceiveAToken = receiveAToken;
        if (reenterTarget != address(0)) {
            (bool ok, bytes memory res) = reenterTarget.call(reenterData);
            reenterAttempted = true;
            if (!ok && res.length >= 4) {
                bytes4 got;
                assembly {
                    got := mload(add(res, 32))
                }
                reenterSelector = got;
            }
        }
    }

    function flashLoanSimple(address receiver, address asset, uint256 amount, bytes calldata params, uint16)
        external
        returns (bool)
    {
        uint256 before = IULTok(asset).balanceOf(address(this));
        require(IULTok(asset).transfer(receiver, amount), "lend");
        (bool ok, bytes memory res) = receiver.call(
            abi.encodeWithSignature(
                "executeOperation(address,uint256,uint256,address,bytes)", asset, amount, premium, receiver, params
            )
        );
        if (!ok) {
            assembly {
                returndatacopy(0, 0, returndatasize())
                revert(0, returndatasize())
            }
        }
        require(res.length == 32 && abi.decode(res, (bool)), "callback failed");
        require(
            IULTok(asset).transferFrom(receiver, address(this), amount + premium), "repay"
        );
        require(IULTok(asset).balanceOf(address(this)) >= before, "NOT_REPAID");
        return true;
    }

    function getReserveData(address) external view returns (IAavePoolRoute.ReserveData memory r) {
        r.aTokenAddress = address(this);
    }
}

interface IULUnlock {
    function unlockCallback(bytes calldata data) external returns (bytes memory);
}

/// ERC-3156 puller that takes only half of the allowance it was given. Used to
/// prove that a provider which under-pulls is not left with an open allowance
/// when the route returns.
contract ULTComet {
    ULTstTok public immutable token;
    uint256 public pulled;
    uint256 public allowanceSeen;
    bytes32 internal constant CALLBACK_SUCCESS = keccak256("ERC3156FlashBorrower.onFlashLoan");

    constructor(ULTstTok token_) {
        token = token_;
    }

    function flashLoan(address receiver, address asset, uint256 amount, bytes calldata data) external returns (bool) {
        require(asset == address(token), "wrong asset");
        require(token.transfer(receiver, amount), "lend");
        (bool ok, bytes memory ret) = receiver.call(
            abi.encodeWithSignature(
                "onFlashLoan(address,address,uint256,uint256,bytes)", receiver, asset, amount, 0, data
            )
        );
        if (!ok) {
            assembly {
                revert(add(ret, 32), mload(ret))
            }
        }
        require(abi.decode(ret, (bytes32)) == CALLBACK_SUCCESS, "callback hash");
        allowanceSeen = token.allowance(receiver, address(this));
        uint256 take = allowanceSeen / 2;
        require(token.transferFrom(receiver, address(this), take), "pull failed");
        pulled = take;
        return true;
    }
}

/// Uniswap V4 PoolManager stand-in: tracks per-currency deltas, enforces zero
/// deltas when `unlock` returns (at least for the two currencies the swap
/// touched), and pays `out = consumed * rateNum / rateDen` where `consumed` is
/// `consumeNum / consumeDen` of the input (partial fills supported).
contract ULTManager {
    mapping(address => uint256) public synced;
    mapping(address => int256) public net;
    mapping(address => bool) public touched;
    address public lastSynced;
    address public lastTokenIn;
    address public lastTokenOut;
    uint256 public lastAmountIn;
    uint256 public rateNum = 1;
    uint256 public rateDen = 1;
    uint256 public consumeNum = 1;
    uint256 public consumeDen = 1;
    uint256 public swapCalls;
    bool public netted;

    function setRate(uint256 num, uint256 den) external {
        rateNum = num;
        rateDen = den;
    }

    function setConsume(uint256 num, uint256 den) external {
        consumeNum = num;
        consumeDen = den;
    }

    function sync(address currency) external {
        lastSynced = currency;
        synced[currency] = IULTok(currency).balanceOf(address(this));
    }

    function settle() external returns (uint256 paid) {
        address c = lastSynced;
        paid = IULTok(c).balanceOf(address(this)) - synced[c];
        net[c] += int256(paid);
    }

    function take(address currency, address to, uint256 amount) external {
        net[currency] -= int256(amount);
        require(IULTok(currency).transfer(to, amount), "take failed");
    }

    function swap(
        IUniswapV4PoolManagerRoute.PoolKey calldata key,
        IUniswapV4PoolManagerRoute.SwapParams calldata params,
        bytes calldata
    ) external returns (int256) {
        require(params.amountSpecified < 0, "exact input only");
        address tokenIn = params.zeroForOne ? key.currency0 : key.currency1;
        address tokenOut = params.zeroForOne ? key.currency1 : key.currency0;
        uint256 amountIn = uint256(-params.amountSpecified);
        lastTokenIn = tokenIn;
        lastTokenOut = tokenOut;
        lastAmountIn = amountIn;
        swapCalls += 1;
        uint256 consumed = (amountIn * consumeNum) / consumeDen;
        uint256 out = (consumed * rateNum) / rateDen;
        touched[tokenIn] = true;
        touched[tokenOut] = true;
        net[tokenIn] -= int256(consumed);
        net[tokenOut] += int256(out);
        int128 a0 = params.zeroForOne ? -int128(int256(consumed)) : int128(int256(out));
        int128 a1 = params.zeroForOne ? int128(int256(out)) : -int128(int256(consumed));
        return (int256(a0) << 128) | int256(uint256(uint128(a1)));
    }

    function unlock(bytes calldata data) external returns (bytes memory result) {
        result = IULUnlock(msg.sender).unlockCallback(data);
        require(
            net[lastTokenIn] == 0 && net[lastTokenOut] == 0 && touched[lastTokenIn] && touched[lastTokenOut],
            "CurrencyNotSettled"
        );
        netted = true;
    }
}

interface IULVm {
    function txGasPrice(uint256 newGasPrice) external;
    function coinbase(address newCoinbase) external;
    function deal(address who, uint256 newBalance) external;
}

/// Stands in for the hot keeper key: the only non-owner that may liquidate.
contract ULTKeeper {
    function liquidateRoute(FlashLiquidator f, UniversalLiquidatorBase.LiquidationRoute calldata r) external {
        f.liquidateRoute(r);
    }

    function execute(FlashLiquidator f, UniversalLiquidatorBase.Route calldata r) external {
        f.execute(r);
    }

    function liquidate(FlashLiquidator f, UniversalLiquidatorBase.Params calldata p) external {
        f.liquidate(p);
    }

    function callSetPaused(FlashLiquidator f, bool value) external {
        f.setPaused(value);
    }

    function callConfigure(FlashLiquidator f, UniversalLiquidatorBase.ChainSettings calldata s) external {
        f.configureUniversal(s);
    }

    function liquidateBatch(FlashLiquidator f, UniversalLiquidatorBase.LiquidationRoute[] calldata rs) external {
        f.liquidateBatch(rs);
    }

    function callSetCoinbaseBribeBps(FlashLiquidator f, uint16 bps) external {
        f.setCoinbaseBribeBps(bps);
    }
}

contract UniversalLiquidationTest {
    IULVm internal constant vm = IULVm(address(uint160(uint256(keccak256("hevm cheat code")))));

    FlashLiquidator internal flash;
    ULTstTok internal col;
    ULTstTok internal debt;
    ULTstTok internal wethTok;
    ULTOracle internal oracle;
    ULTVault internal vault;
    ULTPool internal pool;
    ULTRouter internal router;
    ULTFactory internal factory;
    ULTManager internal manager;
    ULTKeeper internal keeper;
    address internal constant V3_POOL = address(0x9301);

    uint256 internal constant BORROW = 10e18;
    uint256 internal constant SEIZED = 10.5e18;

    function setUp() public {
        col = new ULTstTok();
        debt = new ULTstTok();
        wethTok = new ULTWeth();
        oracle = new ULTOracle();
        vault = new ULTVault();
        pool = new ULTPool();
        router = new ULTRouter();
        factory = new ULTFactory();
        manager = new ULTManager();
        keeper = new ULTKeeper();

        oracle.setPrice(address(col), 2000e8);
        oracle.setPrice(address(debt), 2000e8);
        factory.setPool(address(col), address(debt), 500, V3_POOL);
        factory.setPool(address(debt), address(col), 500, V3_POOL);
        factory.setPool(address(col), address(wethTok), 500, V3_POOL);
        factory.setPool(address(wethTok), address(col), 500, V3_POOL);

        debt.mint(address(vault), 100e18);
        debt.mint(address(pool), 100e18);
        debt.mint(address(manager), 1000e18);
        debt.mint(address(router), 1000e18);
        wethTok.mint(address(vault), 100e18);
        wethTok.mint(address(pool), 100e18);
        wethTok.mint(address(router), 1000e18);
        oracle.setPrice(address(wethTok), 2000e8);
        col.mint(address(pool), 1000e18);

        pool.setSeized(SEIZED);

        flash = new FlashLiquidator(
            address(this), address(keeper), address(vault), address(pool), address(router), address(oracle), 10
        );
        uint8[] memory ids = new uint8[](2);
        ids[0] = 2; // Balancer V2
        ids[1] = 1; // Aave V3
        flash.configureUniversal(
            UniversalLiquidatorBase.ChainSettings({
                morpho: address(0x3A0F0),
                poolManager: address(manager),
                v3Factory: address(factory),
                weth: address(wethTok),
                swapFee: 500,
                providers: ids
            })
        );
        flash.setMaxGasPrice(50 gwei);
        flash.setMaxLoan(address(debt), 1_000e18);
        flash.setMaxLoan(address(col), 1_000e18);
        flash.setMaxLoan(address(wethTok), 1_000e18);
        flash.setAllowedPool(V3_POOL, true);
    }

    // --- Helpers --------------------------------------------------------------

    function _v3(address tokenIn, address tokenOut, uint24 fee) internal pure returns (UniversalLiquidatorBase.Leg memory) {
        return UniversalLiquidatorBase.Leg({
            kind: 1,
            tokenIn: tokenIn,
            tokenOut: tokenOut,
            pool: V3_POOL,
            fee: fee,
            tickSpacing: 10,
            hooks: address(0),
            zeroForOne: false,
            sqrtPriceLimitX96: 0,
            minOut: 0
        });
    }

    function _v4(address tokenIn, address tokenOut, uint24 fee) internal pure returns (UniversalLiquidatorBase.Leg memory) {
        return UniversalLiquidatorBase.Leg({
            kind: 2,
            tokenIn: tokenIn,
            tokenOut: tokenOut,
            pool: address(0),
            fee: fee,
            tickSpacing: 10,
            hooks: address(0),
            zeroForOne: false,
            sqrtPriceLimitX96: 1,
            minOut: 0
        });
    }

    function _route(uint8 provider, uint256 debtToCover, UniversalLiquidatorBase.Leg[] memory legs)
        internal
        view
        returns (UniversalLiquidatorBase.LiquidationRoute memory)
    {
        return UniversalLiquidatorBase.LiquidationRoute({
            provider: provider,
            providerAddress: address(0),
            collateralAsset: address(col),
            debtAsset: address(debt),
            user: address(0xA11CE),
            debtToCover: debtToCover,
            minProfit: 0,
            deadline: block.timestamp + 300,
            legs: legs
        });
    }

    function _one(UniversalLiquidatorBase.Leg memory leg)
        internal
        pure
        returns (UniversalLiquidatorBase.Leg[] memory legs)
    {
        legs = new UniversalLiquidatorBase.Leg[](1);
        legs[0] = leg;
    }

    function _expectRevert(bytes memory callData, bytes4 expected) internal {
        (bool ok, bytes memory res) = address(flash).call(callData);
        require(!ok, "call was accepted");
        bytes4 got;
        if (res.length >= 4) {
            assembly {
                got := mload(add(res, 32))
            }
        }
        require(got == expected, "refused for the wrong reason");
    }

    function _keepRevert(bytes memory callData, bytes4 expected) internal {
        (bool ok, bytes memory res) = address(keeper).call(callData);
        require(!ok, "call was accepted");
        bytes4 got;
        if (res.length >= 4) {
            assembly {
                got := mload(add(res, 32))
            }
        }
        require(got == expected, "refused for the wrong reason");
    }

    function _keeperLiquidate(UniversalLiquidatorBase.LiquidationRoute memory r) internal {
        keeper.liquidateRoute(flash, r);
    }

    // --- Happy paths ----------------------------------------------------------

    function testLiquidateRouteBalancerLoanV3LegPaysOwner() public {
        uint256 ownerBefore = debt.balanceOf(address(this));
        uint256 vaultBefore = debt.balanceOf(address(vault));
        UniversalLiquidatorBase.LiquidationRoute memory r = _route(2, BORROW, _one(_v3(address(col), address(debt), 500)));

        _keeperLiquidate(r);

        assertEq(debt.balanceOf(address(this)), ownerBefore + 0.5e18, "owner profit");
        assertEq(debt.balanceOf(address(keeper)), 0, "keeper gets nothing");
        assertEq(debt.balanceOf(address(vault)), vaultBefore, "vault made whole");
        assertEq(debt.balanceOf(address(flash)), 0, "nothing left in the contract");
        assertTrue(pool.called(), "pool called");
        assertEq(pool.lastUser(), address(0xA11CE), "user");
        assertEq(pool.lastDebtToCover(), BORROW, "debt covered");
        assertTrue(!pool.lastReceiveAToken(), "receiveAToken must be false");
        assertEq(debt.allowance(address(flash), address(vault)), 0, "no live debt allowance");
        assertEq(col.allowance(address(flash), address(router)), 0, "no live collateral allowance");
        assertEq(flash.pending(), bytes32(0), "pending cleared");
    }

    function testLiquidateRouteAaveLoanV3LegPaysOwner() public {
        uint256 ownerBefore = debt.balanceOf(address(this));
        uint256 poolBefore = debt.balanceOf(address(pool));
        // Premium 0.05% is covered by the 5% liquidation bonus.
        pool.setPremium(0.005e18);
        // Aave's Pool already holds 100 debt; the flash loan lends from that balance.
        UniversalLiquidatorBase.LiquidationRoute memory r = _route(1, BORROW, _one(_v3(address(col), address(debt), 500)));

        _keeperLiquidate(r);

        assertEq(debt.balanceOf(address(this)), ownerBefore + 0.495e18, "owner profit after premium");
        assertEq(debt.balanceOf(address(pool)), poolBefore + BORROW + 0.005e18, "covered debt plus premium to the Pool");
        assertEq(pool.lastDebtToCover(), BORROW, "debt covered");
        assertEq(debt.allowance(address(flash), address(pool)), 0, "no live debt allowance");
    }

    /// UNI-06 closure: the seized collateral is swapped back to the debt asset
    /// through a Uniswap V4 leg called on the allowlisted PoolManager.
    function testLiquidateRouteV4LegReachesPoolManager() public {
        uint256 ownerBefore = debt.balanceOf(address(this));
        UniversalLiquidatorBase.Leg memory leg = _v4(address(col), address(debt), 500);
        bytes32 keyHash = flash.v4KeyHash(leg);
        flash.setAllowedV4Pool(keyHash, true);
        manager.setRate(1, 1);

        _keeperLiquidate(_route(2, BORROW, _one(leg)));

        assertEq(manager.swapCalls(), 1, "PoolManager swap ran");
        assertEq(manager.lastAmountIn(), SEIZED, "seized collateral swapped");
        assertEq(manager.lastTokenOut(), address(debt), "swapped into the debt asset");
        assertEq(manager.net(address(col)), 0, "input delta settled");
        assertEq(manager.net(address(debt)), 0, "output delta settled");
        assertTrue(manager.netted(), "unlock settled");
        assertEq(debt.balanceOf(address(this)), ownerBefore + 0.5e18, "owner profit");
        assertEq(debt.balanceOf(address(vault)), 100e18, "vault made whole");
    }

    /// A healthy borrower is refused first by liquidateRoute too: the health
    /// check runs before the zero-debt, empty-legs and deadline checks, and
    /// no loan or Pool call is reached. Just below 1.00 the route still runs.
    function testHealthyBorrowerRejectedFirstInLiquidateRoute() public {
        pool.setHealthFactor(1e18);
        UniversalLiquidatorBase.LiquidationRoute memory bad =
            _route(1, 0, new UniversalLiquidatorBase.Leg[](0));
        bad.deadline = 0;
        _expectRevert(
            abi.encodeCall(FlashLiquidator.liquidateRoute, (bad)),
            UniversalLiquidatorBase.BorrowerHealthy.selector
        );
        require(!pool.called(), "a healthy borrower reached the Pool");

        pool.setHealthFactor(13e17);
        _keepRevert(
            abi.encodeWithSelector(ULTKeeper.liquidateRoute.selector, address(flash), bad),
            UniversalLiquidatorBase.BorrowerHealthy.selector
        );

        pool.setHealthFactor(1e18 - 1);
        pool.setPremium(0.005e18);
        UniversalLiquidatorBase.LiquidationRoute memory good =
            _route(1, BORROW, _one(_v3(address(col), address(debt), 500)));
        _keeperLiquidate(good);
        assertTrue(pool.called(), "unhealthy route not liquidated");
    }

    /// A V4 leg that the owner did not allowlist is refused before any loan.
    function testV4LegRefusedWhenKeyNotAllowed() public {
        UniversalLiquidatorBase.Leg memory leg = _v4(address(col), address(debt), 500);
        _expectRevert(
            abi.encodeCall(FlashLiquidator.liquidateRoute, (_route(2, BORROW, _one(leg)))),
            UniversalLiquidatorBase.PoolKeyNotAllowed.selector
        );
    }

    function testV4LegRefusedWithHook() public {
        UniversalLiquidatorBase.Leg memory leg = _v4(address(col), address(debt), 500);
        leg.hooks = address(0x400C);
        _expectRevert(
            abi.encodeCall(FlashLiquidator.liquidateRoute, (_route(2, BORROW, _one(leg)))),
            UniversalLiquidatorBase.UnsupportedHook.selector
        );
    }

    /// A leg with fee 0 uses the chain default from `configureUniversal`.
    function testLegFeeZeroResolvesToChainDefault() public {
        UniversalLiquidatorBase.Leg memory leg = _v3(address(col), address(debt), 0);
        flash.liquidateRoute(_route(2, BORROW, _one(leg)));
        assertEq(uint256(router.lastFee()), 500, "fee 0 resolved to swapFee");
        assertEq(router.lastPath(), abi.encodePacked(address(col), uint24(500), address(debt)), "path");
    }

    /// Aave can cover less than requested (close factor); the unspent part of
    /// the loan still counts toward repayment.
    function testCloseFactorPartialCoverStillRepays() public {
        pool.setCap(6e18);
        // Seize proportionally less: 6 * 1.05 = 6.3 collateral.
        pool.setSeized(6.3e18);
        uint256 ownerBefore = debt.balanceOf(address(this));

        flash.liquidateRoute(_route(2, BORROW, _one(_v3(address(col), address(debt), 500))));

        assertEq(pool.lastDebtToCover(), 6e18, "capped cover");
        assertEq(debt.balanceOf(address(this)), ownerBefore + 0.3e18, "profit on the covered part");
        assertEq(debt.balanceOf(address(vault)), 100e18, "vault made whole");
        assertEq(debt.allowance(address(flash), address(vault)), 0, "no live debt allowance");
    }

    // --- Money guards ---------------------------------------------------------

    /// Profit below the owner's bps floor reverts after the swap (the loan is
    /// already repaid in the same call, so nothing moves).
    function testBpsFloorRefusesThinProfit() public {
        flash.setMinProfitBps(500); // 5% of the 10 debt = 0.5
        pool.setSeized(10.2e18); // 2% bonus < 5% floor
        _keepRevert(
            abi.encodeWithSelector(ULTKeeper.liquidateRoute.selector, address(flash), _route(2, BORROW, _one(_v3(address(col), address(debt), 500)))),
            UniversalLiquidatorBase.NotProfitable.selector
        );
        assertEq(debt.balanceOf(address(this)), 0, "owner paid nothing");
    }

    /// A swap that cannot cover principal plus fee reverts with RepayShortfall.
    function testSwapBelowPrincipalRefusedWithRepayShortfall() public {
        router.setRate(99, 100); // 10.5 * 0.99 = 10.395 < 10 owed? no: 10.395 >= 10. Use a lower rate.
        router.setRate(9, 10); // 9.45 < 10 owed
        _expectRevert(
            abi.encodeCall(FlashLiquidator.liquidateRoute, (_route(2, BORROW, _one(_v3(address(col), address(debt), 500))))),
            UniversalLiquidatorBase.RepayShortfall.selector
        );
    }

    /// The route's own `minProfit`, in debt units, is a second floor on top of
    /// the bps rule.
    function testRouteMinProfitIsASecondFloor() public {
        UniversalLiquidatorBase.LiquidationRoute memory r = _route(2, BORROW, _one(_v3(address(col), address(debt), 500)));
        r.minProfit = 0.6e18; // available after swap is 0.5 above the loan
        _expectRevert(
            abi.encodeCall(FlashLiquidator.liquidateRoute, (r)), UniversalLiquidatorBase.NotProfitable.selector
        );
        r.minProfit = 0.4e18;
        flash.liquidateRoute(r);
        assertEq(debt.balanceOf(address(this)), 0.5e18, "profit still paid in full");
    }

    function testCapUnsetRefused() public {
        flash.setMaxLoan(address(debt), 0);
        _expectRevert(
            abi.encodeCall(FlashLiquidator.liquidateRoute, (_route(2, BORROW, _one(_v3(address(col), address(debt), 500))))),
            UniversalLiquidatorBase.CapUnset.selector
        );
    }

    function testAboveTradeCapRefused() public {
        flash.setMaxLoan(address(debt), 5e18);
        _expectRevert(
            abi.encodeCall(FlashLiquidator.liquidateRoute, (_route(2, BORROW, _one(_v3(address(col), address(debt), 500))))),
            UniversalLiquidatorBase.AboveTradeCap.selector
        );
    }

    function testGasCapUnsetAndAboveRefused() public {
        UniversalLiquidatorBase.LiquidationRoute memory r = _route(2, BORROW, _one(_v3(address(col), address(debt), 500)));
        flash.setMaxGasPrice(0);
        _expectRevert(abi.encodeCall(FlashLiquidator.liquidateRoute, (r)), UniversalLiquidatorBase.GasCapUnset.selector);
        flash.setMaxGasPrice(50 gwei);
        vm.txGasPrice(100 gwei);
        _expectRevert(
            abi.encodeCall(FlashLiquidator.liquidateRoute, (r)), UniversalLiquidatorBase.GasPriceAboveCap.selector
        );
    }

    function testDeadlineExpiredRefused() public {
        UniversalLiquidatorBase.LiquidationRoute memory r = _route(2, BORROW, _one(_v3(address(col), address(debt), 500)));
        r.deadline = 0;
        _expectRevert(
            abi.encodeCall(FlashLiquidator.liquidateRoute, (r)), UniversalLiquidatorBase.DeadlineExpired.selector
        );
    }

    function testStrangerCannotLiquidate() public {
        ULTKeeper stranger = new ULTKeeper();
        UniversalLiquidatorBase.LiquidationRoute memory r = _route(2, BORROW, _one(_v3(address(col), address(debt), 500)));
        (bool ok, bytes memory res) = address(stranger).call(
            abi.encodeWithSelector(ULTKeeper.liquidateRoute.selector, address(flash), r)
        );
        require(!ok, "stranger accepted");
        bytes4 got;
        assembly {
            got := mload(add(res, 32))
        }
        require(got == UniversalLiquidatorBase.NotOperator.selector, "wrong error");
    }

    function testOperatorCannotAdmin() public {
        (bool ok, bytes memory res) = address(keeper).call(
            abi.encodeWithSelector(ULTKeeper.callSetPaused.selector, address(flash), true)
        );
        require(!ok, "operator changed pause");
        bytes4 got;
        assembly {
            got := mload(add(res, 32))
        }
        require(got == UniversalLiquidatorBase.NotOwner.selector, "wrong error");
    }

    // --- Pause, rescue, reentrancy --------------------------------------------

    function testPauseBlocksEveryEntryPoint() public {
        UniversalLiquidatorBase.LiquidationRoute memory r = _route(2, BORROW, _one(_v3(address(col), address(debt), 500)));
        UniversalLiquidatorBase.Leg[] memory legs = _one(_v3(address(debt), address(col), 500));
        UniversalLiquidatorBase.Route memory route = UniversalLiquidatorBase.Route({
            provider: 2,
            providerAddress: address(0),
            asset: address(debt),
            amount: 1e18,
            minOut: 0,
            minProfitUsd: 0,
            deadline: block.timestamp + 300,
            legs: legs
        });
        UniversalLiquidatorBase.Params memory p = UniversalLiquidatorBase.Params({
            collateralAsset: address(col),
            debtAsset: address(debt),
            user: address(0xA11CE),
            debtToCover: 1e18,
            swapPath: abi.encodePacked(address(col), uint24(500), address(debt)),
            deadline: block.timestamp + 300
        });
        flash.setPaused(true);
        _keepRevert(
            abi.encodeWithSelector(ULTKeeper.liquidateRoute.selector, address(flash), r),
            UniversalLiquidatorBase.Paused.selector
        );
        _keepRevert(
            abi.encodeWithSelector(ULTKeeper.execute.selector, address(flash), route),
            UniversalLiquidatorBase.Paused.selector
        );
        _keepRevert(
            abi.encodeWithSelector(ULTKeeper.liquidate.selector, address(flash), p),
            UniversalLiquidatorBase.Paused.selector
        );
    }

    function testRescueTokenWorksWhilePaused() public {
        debt.mint(address(flash), 3e18);
        flash.setPaused(true);
        flash.rescueToken(address(debt), address(this), 3e18);
        assertEq(debt.balanceOf(address(this)), 3e18, "rescued while paused");
        assertEq(debt.balanceOf(address(flash)), 0, "contract emptied");
    }

    function testReentrancyLockedDuringCallback() public {
        UniversalLiquidatorBase.LiquidationRoute memory r = _route(2, BORROW, _one(_v3(address(col), address(debt), 500)));
        pool.setReenter(address(flash), abi.encodeCall(FlashLiquidator.liquidateRoute, (r)));
        _keeperLiquidate(r);
        assertTrue(pool.reenterAttempted(), "reentry attempted");
        require(pool.reenterSelector() == UniversalLiquidatorBase.Reentrancy.selector, "reentry hit the lock");
        assertEq(debt.balanceOf(address(this)), 0.5e18, "outer call still settled");
    }

    // --- Provider and configuration guards ------------------------------------

    function testUnconfiguredContractRefusesRoutes() public {
        FlashLiquidator fresh = new FlashLiquidator(
            address(this), address(keeper), address(vault), address(pool), address(router), address(oracle), 10
        );
        fresh.setMaxGasPrice(50 gwei);
        fresh.setMaxLoan(address(debt), 1_000e18);
        UniversalLiquidatorBase.LiquidationRoute memory r = _route(2, BORROW, _one(_v3(address(col), address(debt), 500)));
        (bool ok, bytes memory res) = address(keeper).call(
            abi.encodeWithSelector(ULTKeeper.liquidateRoute.selector, address(fresh), r)
        );
        require(!ok, "unconfigured accepted");
        bytes4 got;
        assembly {
            got := mload(add(res, 32))
        }
        require(got == UniversalLiquidatorBase.ProviderNotEnabled.selector, "wrong error");
    }

    function testDisabledProviderRefused() public {
        UniversalLiquidatorBase.LiquidationRoute memory r = _route(2, BORROW, _one(_v3(address(col), address(debt), 500)));
        flash.setProviderEnabled(2, false);
        _expectRevert(
            abi.encodeCall(FlashLiquidator.liquidateRoute, (r)), UniversalLiquidatorBase.ProviderNotEnabled.selector
        );
        flash.setProviderEnabled(2, true);
        flash.liquidateRoute(r);
        assertEq(debt.balanceOf(address(this)), 0.5e18, "works again once re-enabled");
    }

    function testUnknownProviderRefused() public {
        UniversalLiquidatorBase.LiquidationRoute memory r = _route(19, BORROW, _one(_v3(address(col), address(debt), 500)));
        _expectRevert(
            abi.encodeCall(FlashLiquidator.liquidateRoute, (r)), UniversalLiquidatorBase.UnknownProvider.selector
        );
        r.provider = 0;
        _expectRevert(
            abi.encodeCall(FlashLiquidator.liquidateRoute, (r)), UniversalLiquidatorBase.UnknownProvider.selector
        );
    }

    function testFixedProviderAddressMismatchRefused() public {
        UniversalLiquidatorBase.LiquidationRoute memory r = _route(2, BORROW, _one(_v3(address(col), address(debt), 500)));
        r.providerAddress = address(0xBAD);
        _expectRevert(
            abi.encodeCall(FlashLiquidator.liquidateRoute, (r)), UniversalLiquidatorBase.ProviderMismatch.selector
        );
    }

    function testVariableProviderNeedsAnAddress() public {
        flash.setProviderEnabled(4, true);
        UniversalLiquidatorBase.LiquidationRoute memory r = _route(4, BORROW, _one(_v3(address(col), address(debt), 500)));
        r.providerAddress = address(0);
        _expectRevert(abi.encodeCall(FlashLiquidator.liquidateRoute, (r)), UniversalLiquidatorBase.ZeroAddress.selector);
    }

    function testProviderSizeIsChecked() public {
        FlashLiquidator fresh = new FlashLiquidator(
            address(this), address(keeper), address(vault), address(pool), address(router), address(oracle), 10
        );
        uint8[] memory ids = new uint8[](1);
        ids[0] = 2;
        fresh.configureUniversal(
            UniversalLiquidatorBase.ChainSettings({
                morpho: address(0x3A0F0),
                poolManager: address(manager),
                v3Factory: address(factory),
                weth: address(wethTok),
                swapFee: 500,
                providers: ids
            })
        );
        fresh.setMaxGasPrice(50 gwei);
        fresh.setMaxLoan(address(debt), 1_000e18);
        fresh.setAllowedPool(V3_POOL, true);
        // Only 100 debt sits in the vault.
        UniversalLiquidatorBase.LiquidationRoute memory r = _route(2, 200e18, _one(_v3(address(col), address(debt), 500)));
        (bool ok, bytes memory res) = address(keeper).call(
            abi.encodeWithSelector(ULTKeeper.liquidateRoute.selector, address(fresh), r)
        );
        require(!ok, "oversize accepted");
        bytes4 got;
        assembly {
            got := mload(add(res, 32))
        }
        require(got == UniversalLiquidatorBase.AmountAboveProviderSize.selector, "wrong error");
    }

    function testConfigureIsOwnerOnlyAndOnce() public {
        uint8[] memory ids = new uint8[](1);
        ids[0] = 2;
        UniversalLiquidatorBase.ChainSettings memory s = UniversalLiquidatorBase.ChainSettings({
            morpho: address(0x3A0F0),
            poolManager: address(manager),
            v3Factory: address(factory),
            weth: address(wethTok),
            swapFee: 500,
            providers: ids
        });
        // Second call refused.
        _expectRevert(abi.encodeCall(FlashLiquidator.configureUniversal, (s)), UniversalLiquidatorBase.AlreadyConfigured.selector);
        // Operator may not call it on a fresh contract either.
        FlashLiquidator fresh = new FlashLiquidator(
            address(this), address(keeper), address(vault), address(pool), address(router), address(oracle), 10
        );
        (bool ok, bytes memory res) = address(keeper).call(
            abi.encodeWithSelector(ULTKeeper.callConfigure.selector, address(fresh), s)
        );
        require(!ok, "operator configured");
        bytes4 got;
        assembly {
            got := mload(add(res, 32))
        }
        require(got == UniversalLiquidatorBase.NotOwner.selector, "wrong error");
    }

    function testConfigureRefusesBadSettings() public {
        FlashLiquidator fresh = new FlashLiquidator(
            address(this), address(keeper), address(vault), address(pool), address(router), address(oracle), 10
        );
        uint8[] memory ids = new uint8[](1);
        ids[0] = 2;
        UniversalLiquidatorBase.ChainSettings memory s = UniversalLiquidatorBase.ChainSettings({
            morpho: address(0x3A0F0),
            poolManager: address(manager),
            v3Factory: address(factory),
            weth: address(wethTok),
            swapFee: 500,
            providers: ids
        });
        (bool ok, bytes memory res) = address(fresh).call(
            abi.encodeCall(FlashLiquidator.configureUniversal, (_withFee(s, 777)))
        );
        require(!ok, "bad fee accepted");
        bytes4 got;
        assembly {
            got := mload(add(res, 32))
        }
        require(got == UniversalLiquidatorBase.DynamicFeeUnsupported.selector, "fee error");

        (ok, res) = address(fresh).call(abi.encodeCall(FlashLiquidator.configureUniversal, (_withMorpho(s, address(0)))));
        require(!ok, "zero morpho accepted");
        assembly {
            got := mload(add(res, 32))
        }
        require(got == UniversalLiquidatorBase.ZeroAddress.selector, "zero error");

        s.morpho = address(0x3A0F0);
        s.swapFee = 500;
        uint8[] memory badIds = new uint8[](1);
        badIds[0] = 19;
        (ok, res) = address(fresh).call(
            abi.encodeCall(FlashLiquidator.configureUniversal, (_withProviders(s, badIds)))
        );
        require(!ok, "unknown provider accepted");
        assembly {
            got := mload(add(res, 32))
        }
        require(got == UniversalLiquidatorBase.UnknownProvider.selector, "provider error");

        uint8[] memory none = new uint8[](0);
        (ok, res) = address(fresh).call(abi.encodeCall(FlashLiquidator.configureUniversal, (_withProviders(s, none))));
        require(!ok, "empty providers accepted");
        assembly {
            got := mload(add(res, 32))
        }
        require(got == UniversalLiquidatorBase.BadRoute.selector, "empty error");
    }

    function _withFee(UniversalLiquidatorBase.ChainSettings memory s, uint24 fee)
        internal
        pure
        returns (UniversalLiquidatorBase.ChainSettings memory)
    {
        s.swapFee = fee;
        return s;
    }

    function _withMorpho(UniversalLiquidatorBase.ChainSettings memory s, address morpho)
        internal
        pure
        returns (UniversalLiquidatorBase.ChainSettings memory)
    {
        s.morpho = morpho;
        return s;
    }

    function _withProviders(UniversalLiquidatorBase.ChainSettings memory s, uint8[] memory ids)
        internal
        pure
        returns (UniversalLiquidatorBase.ChainSettings memory)
    {
        s.providers = ids;
        return s;
    }

    // --- Leg validation -------------------------------------------------------

    function testLegsMustEndInDebtAsset() public {
        _expectRevert(
            abi.encodeCall(
                FlashLiquidator.liquidateRoute,
                (_route(2, BORROW, _one(_v3(address(col), address(wethTok), 500))))
            ),
            UniversalLiquidatorBase.BadRoute.selector
        );
    }

    function testLegTokenInMustChain() public {
        _expectRevert(
            abi.encodeCall(
                FlashLiquidator.liquidateRoute,
                (_route(2, BORROW, _one(_v3(address(debt), address(col), 500))))
            ),
            UniversalLiquidatorBase.BadLegs.selector
        );
    }

    function testPoolNotAllowedRefused() public {
        flash.setAllowedPool(V3_POOL, false);
        _expectRevert(
            abi.encodeCall(FlashLiquidator.liquidateRoute, (_route(2, BORROW, _one(_v3(address(col), address(debt), 500))))),
            UniversalLiquidatorBase.PoolNotAllowed.selector
        );
    }

    function testFactoryMismatchRefused() public {
        UniversalLiquidatorBase.Leg memory leg = _v3(address(col), address(debt), 500);
        leg.pool = address(0x9302);
        _expectRevert(
            abi.encodeCall(FlashLiquidator.liquidateRoute, (_route(2, BORROW, _one(leg)))),
            UniversalLiquidatorBase.BadPool.selector
        );
    }

    function testNoLegsAndTooManyLegsRefused() public {
        UniversalLiquidatorBase.Leg[] memory none = new UniversalLiquidatorBase.Leg[](0);
        UniversalLiquidatorBase.LiquidationRoute memory r = _route(2, BORROW, none);
        _expectRevert(abi.encodeCall(FlashLiquidator.liquidateRoute, (r)), UniversalLiquidatorBase.BadLegs.selector);

        UniversalLiquidatorBase.Leg[] memory five = new UniversalLiquidatorBase.Leg[](5);
        for (uint256 i = 0; i < 5; i++) five[i] = _v3(address(col), address(debt), 500);
        r = _route(2, BORROW, five);
        _expectRevert(abi.encodeCall(FlashLiquidator.liquidateRoute, (r)), UniversalLiquidatorBase.TooManyLegs.selector);
    }

    function testZeroDebtToCoverRefused() public {
        _expectRevert(
            abi.encodeCall(FlashLiquidator.liquidateRoute, (_route(2, 0, _one(_v3(address(col), address(debt), 500))))),
            UniversalLiquidatorBase.BadRoute.selector
        );
    }

    // --- Stranger callbacks ---------------------------------------------------

    function testDirectCallbacksRefused() public {
        address[] memory tokens = new address[](1);
        tokens[0] = address(debt);
        uint256[] memory amounts = new uint256[](1);
        amounts[0] = 1e18;
        uint256[] memory fees = new uint256[](1);
        (bool ok, bytes memory res) =
            address(flash).call(abi.encodeWithSignature("receiveFlashLoan(address[],uint256[],uint256[],bytes)", tokens, amounts, fees, ""));
        require(!ok, "receiveFlashLoan accepted a stranger");
        bytes4 got;
        assembly {
            got := mload(add(res, 32))
        }
        require(got == UniversalLiquidatorBase.NotProvider.selector, "receiveFlashLoan error");

        (ok, res) = address(flash).call(
            abi.encodeWithSignature("onFlashLoan(address,address,uint256,uint256,bytes)", address(this), address(debt), 1e18, 0, "")
        );
        require(!ok, "onFlashLoan accepted a stranger");
        assembly {
            got := mload(add(res, 32))
        }
        require(got == UniversalLiquidatorBase.NotProvider.selector, "onFlashLoan error");

        (ok, res) = address(flash).call(abi.encodeWithSignature("unlockCallback(bytes)", ""));
        require(!ok, "unlockCallback accepted a stranger");
        assembly {
            got := mload(add(res, 32))
        }
        require(got == UniversalLiquidatorBase.NotProvider.selector, "unlockCallback error");
    }

    /// A Vault that reports a different loan than requested is refused.
    function testMangledLoanAmountRefused() public {
        vault.setMangleAmount(true);
        _expectRevert(
            abi.encodeCall(FlashLiquidator.liquidateRoute, (_route(2, BORROW, _one(_v3(address(col), address(debt), 500))))),
            UniversalLiquidatorBase.BadRoute.selector
        );
    }

    // --- Audit fixes (m247): allowance revoke, zero debt, floor oracle --------

    /// A puller that takes only half of the allowance it was given must not be
    /// left with an open allowance after `liquidateRoute` returns.
    function testLiquidateRouteUnderPullingProviderLeavesNoAllowance() public {
        ULTComet comet = new ULTComet(debt);
        flash.setProviderEnabled(5, true); // Compound V3 shape
        debt.mint(address(comet), 100e18);
        UniversalLiquidatorBase.LiquidationRoute memory r = _route(5, BORROW, _one(_v3(address(col), address(debt), 500)));
        r.providerAddress = address(comet);

        _keeperLiquidate(r);

        assertEq(comet.allowanceSeen(), BORROW, "allowance was not set to the loan");
        assertEq(comet.pulled(), BORROW / 2, "provider did not pull half");
        assertEq(debt.allowance(address(flash), address(comet)), 0, "allowance outlived the route");
        assertEq(debt.balanceOf(address(this)), 0.5e18, "owner still paid the profit");
        assertEq(debt.balanceOf(address(comet)), 95e18, "provider pulled half");
    }

    /// Legacy `liquidate` must refuse a zero cover, as `liquidateRoute` and
    /// `execute` already do. Without the guard the mock pool still hands over
    /// collateral for a zero cover and the swap pays it out as profit.
    function testLegacyLiquidateZeroDebtRefused() public {
        bytes memory path = abi.encodePacked(address(col), uint24(500), address(debt));
        flash.setPathAllowed(path, true);
        UniversalLiquidatorBase.Params memory p = UniversalLiquidatorBase.Params({
            collateralAsset: address(col),
            debtAsset: address(debt),
            user: address(0xA11CE),
            debtToCover: 0,
            swapPath: path,
            deadline: block.timestamp + 300
        });
        _keepRevert(
            abi.encodeWithSelector(ULTKeeper.liquidate.selector, address(flash), p),
            UniversalLiquidatorBase.BadRoute.selector
        );
    }

    /// A route floor made only from `minProfitBps` needs no oracle price, and
    /// both floors off need no price or decimals either. With the oracle price
    /// at zero the route must still settle on a profitable swap.
    function testRouteFloorWithoutUsdDoesNotReadTheOracle() public {
        col.mint(address(router), 100e18);
        UniversalLiquidatorBase.Leg[] memory legs = new UniversalLiquidatorBase.Leg[](2);
        legs[0] = _v3(address(debt), address(col), 500);
        legs[1] = _v3(address(col), address(debt), 500);
        UniversalLiquidatorBase.Route memory route = UniversalLiquidatorBase.Route({
            provider: 2,
            providerAddress: address(0),
            asset: address(debt),
            amount: BORROW,
            minOut: 0,
            minProfitUsd: 0,
            deadline: block.timestamp + 300,
            legs: legs
        });
        oracle.setPrice(address(debt), 0);

        // bps floor on (10), USD floor off: the oracle is not needed.
        router.setRate(1001, 1000);
        keeper.execute(flash, route);
        assertEq(debt.balanceOf(address(this)), 0.02001e18, "owner paid the surplus over the bps floor");
        assertEq(debt.balanceOf(address(vault)), 100e18, "vault made whole");

        // Both floors off: still no oracle read.
        flash.setMinProfitBps(0);
        router.setRate(1, 1);
        keeper.execute(flash, route);
        assertEq(debt.balanceOf(address(vault)), 100e18, "vault made whole with both floors off");
        assertEq(debt.balanceOf(address(flash)), 0, "nothing left in the contract");
    }

    // --- m352 completeness: batch, retry, treasury, coinbase bribe ----------

    function testLiquidateBatchTwoRoutesPaysOwnerTwice() public {
        uint256 ownerBefore = debt.balanceOf(address(this));
        UniversalLiquidatorBase.LiquidationRoute[] memory routes =
            new UniversalLiquidatorBase.LiquidationRoute[](2);
        routes[0] = _route(2, BORROW, _one(_v3(address(col), address(debt), 500)));
        routes[1] = _route(2, BORROW, _one(_v3(address(col), address(debt), 500)));
        keeper.liquidateBatch(flash, routes);
        assertEq(debt.balanceOf(address(this)), ownerBefore + 1e18, "two liquidation profits");
        assertEq(debt.balanceOf(address(vault)), 100e18, "vault made whole on both loans");
        assertEq(debt.balanceOf(address(flash)), 0, "nothing left after batch");
    }

    function testLiquidateBatchIsAtomicOnSecondRouteFailure() public {
        uint256 ownerBefore = debt.balanceOf(address(this));
        UniversalLiquidatorBase.LiquidationRoute[] memory routes =
            new UniversalLiquidatorBase.LiquidationRoute[](2);
        routes[0] = _route(2, BORROW, _one(_v3(address(col), address(debt), 500)));
        routes[1] = _route(2, BORROW, _one(_v3(address(col), address(debt), 500)));
        routes[1].deadline = 0;
        _keepRevert(
            abi.encodeWithSelector(ULTKeeper.liquidateBatch.selector, flash, routes),
            UniversalLiquidatorBase.DeadlineExpired.selector
        );
        assertEq(debt.balanceOf(address(this)), ownerBefore, "no partial profit from reverted batch");
        assertEq(debt.balanceOf(address(vault)), 100e18, "vault untouched by reverted batch");
        assertTrue(!pool.called(), "pool state rolled back with batch");
    }

    function testLiquidateBatchRefusesEmptyAndOversize() public {
        UniversalLiquidatorBase.LiquidationRoute[] memory none =
            new UniversalLiquidatorBase.LiquidationRoute[](0);
        _keepRevert(
            abi.encodeWithSelector(ULTKeeper.liquidateBatch.selector, flash, none),
            UniversalLiquidatorBase.BadRoute.selector
        );
        UniversalLiquidatorBase.LiquidationRoute[] memory tooMany =
            new UniversalLiquidatorBase.LiquidationRoute[](17);
        _keepRevert(
            abi.encodeWithSelector(ULTKeeper.liquidateBatch.selector, flash, tooMany),
            UniversalLiquidatorBase.TooManyLiquidations.selector
        );
    }

    function testLiquidationRetriesWithNinetyPercentWhenPoolRejectsFullDebt() public {
        pool.setSeized(9.45e18);
        pool.setRevertAbove(9e18);
        uint256 ownerBefore = debt.balanceOf(address(this));
        UniversalLiquidatorBase.LiquidationRoute memory r =
            _route(2, BORROW, _one(_v3(address(col), address(debt), 500)));
        _keeperLiquidate(r);
        assertEq(pool.lastDebtToCover(), 9e18, "retry scaled debt to 90 percent");
        assertEq(debt.balanceOf(address(this)), ownerBefore + 0.45e18, "profit on scaled liquidation");
        assertEq(debt.balanceOf(address(vault)), 100e18, "full flash loan repaid");
        assertEq(debt.balanceOf(address(flash)), 0, "nothing left after retry");
    }

    function testLiquidationStopsAfterFourFailedAttempts() public {
        pool.setRevertAbove(1);
        UniversalLiquidatorBase.LiquidationRoute memory r =
            _route(2, BORROW, _one(_v3(address(col), address(debt), 500)));
        (bool ok, bytes memory res) = address(keeper).call(
            abi.encodeWithSelector(ULTKeeper.liquidateRoute.selector, flash, r)
        );
        require(!ok, "four failed attempts must revert");
        require(
            keccak256(res) == keccak256(abi.encodeWithSignature("Error(string)", "TOO_MUCH_DEBT")),
            "last Aave revert reason must bubble"
        );
    }

    /// There is no treasury switch: the old setTreasury/clearTreasury/treasury
    /// selectors do not exist, and every unit of profit pays the immutable owner.
    function testNoTreasurySwitchAndProfitAlwaysPaysImmutableOwner() public {
        address attacker = address(0x7EA5);
        (bool setOk,) = address(flash).call(abi.encodeWithSignature("setTreasury(address)", attacker));
        require(!setOk, "setTreasury must not exist");
        (bool clearOk,) = address(flash).call(abi.encodeWithSignature("clearTreasury()"));
        require(!clearOk, "clearTreasury must not exist");
        (bool getterOk,) = address(flash).call(abi.encodeWithSignature("treasury()"));
        require(!getterOk, "treasury getter must not exist");

        uint256 ownerBefore = debt.balanceOf(address(this));
        _keeperLiquidate(_route(2, BORROW, _one(_v3(address(col), address(debt), 500))));
        assertEq(debt.balanceOf(address(this)), ownerBefore + 0.5e18, "owner receives all liquidation profit");
        assertEq(debt.balanceOf(attacker), 0, "no other recipient receives profit");

        col.mint(address(router), 100e18);
        UniversalLiquidatorBase.Leg[] memory legs = new UniversalLiquidatorBase.Leg[](2);
        legs[0] = _v3(address(debt), address(col), 500);
        legs[1] = _v3(address(col), address(debt), 500);
        UniversalLiquidatorBase.Route memory route = UniversalLiquidatorBase.Route({
            provider: 2,
            providerAddress: address(0),
            asset: address(debt),
            amount: BORROW,
            minOut: 0,
            minProfitUsd: 0,
            deadline: block.timestamp + 300,
            legs: legs
        });
        router.setRate(1, 1);
        uint256 ownerBeforeRoute = debt.balanceOf(address(this));
        keeper.execute(flash, route);
        assertEq(debt.balanceOf(address(this)), ownerBeforeRoute, "route with zero surplus pays no one else");
        assertEq(debt.balanceOf(attacker), 0, "route pays the owner only");
    }

    /// V3 passes the leg floor to SwapRouter02 as amountOutMinimum. With a
    /// router that enforces it, a short output reverts at the router; when a
    /// router skips the check, the contract's own per-leg check still refuses.
    function testV3LegMinOutIsPassedAndEnforced() public {
        UniversalLiquidatorBase.Leg memory leg = _v3(address(col), address(debt), 500);
        leg.minOut = 11e18; // swap returns 10.5 debt for 10.5 collateral at rate 1
        bytes memory callData =
            abi.encodeCall(FlashLiquidator.liquidateRoute, (_route(2, BORROW, _one(leg))));
        (bool ok, bytes memory res) = address(flash).call(callData);
        require(!ok, "short V3 output accepted");
        require(
            keccak256(res) == keccak256(abi.encodeWithSignature("Error(string)", "Too little received")),
            "V3 router must see the leg minOut"
        );

        router.setSkipsMinimum(true);
        router.setRate(1, 1);
        _expectRevert(callData, UniversalLiquidatorBase.NotProfitable.selector);

        router.setSkipsMinimum(false);
        leg.minOut = 10e18;
        flash.liquidateRoute(_route(2, BORROW, _one(leg)));
        assertEq(router.lastAmountOutMinimum(), 10e18, "amountOutMinimum equals leg.minOut");
        assertEq(debt.balanceOf(address(this)), 0.5e18, "profit with the leg floor met");
    }

    /// V4 checks the measured swap output against the leg floor before taking
    /// the output out of the PoolManager.
    function testV4LegMinOutIsEnforced() public {
        UniversalLiquidatorBase.Leg memory leg = _v4(address(col), address(debt), 500);
        bytes32 keyHash = flash.v4KeyHash(leg);
        flash.setAllowedV4Pool(keyHash, true);
        manager.setRate(1, 1); // 10.5 collateral -> 10.5 debt
        leg.minOut = 11e18;
        _expectRevert(
            abi.encodeCall(FlashLiquidator.liquidateRoute, (_route(2, BORROW, _one(leg)))),
            UniversalLiquidatorBase.NotProfitable.selector
        );
        leg.minOut = 10e18;
        uint256 ownerBefore = debt.balanceOf(address(this));
        flash.liquidateRoute(_route(2, BORROW, _one(leg)));
        assertEq(debt.balanceOf(address(this)), ownerBefore + 0.5e18, "V4 leg pays owner when floor met");
    }

    function testCoinbaseBribePaidFromWethLiquidationProfit() public {
        FlashLiquidator wflash = new FlashLiquidator(
            address(this), address(keeper), address(vault), address(pool), address(router), address(oracle), 10
        );
        uint8[] memory ids = new uint8[](2);
        ids[0] = 2;
        ids[1] = 1;
        wflash.configureUniversal(
            UniversalLiquidatorBase.ChainSettings({
                morpho: address(0x3A0F0),
                poolManager: address(manager),
                v3Factory: address(factory),
                weth: address(wethTok),
                swapFee: 500,
                providers: ids
            })
        );
        wflash.setMaxGasPrice(50 gwei);
        wflash.setMaxLoan(address(wethTok), 1_000e18);
        wflash.setMaxLoan(address(col), 1_000e18);
        wflash.setAllowedPool(V3_POOL, true);
        wflash.setCoinbaseBribeBps(1_000);
        assertEq(uint256(wflash.coinbaseBribeBps()), 1_000, "bribe bps recorded");

        address coinbase = address(0xC01B);
        vm.coinbase(coinbase);
        vm.deal(address(wethTok), 10e18);
        uint256 ownerBefore = wethTok.balanceOf(address(this));
        UniversalLiquidatorBase.LiquidationRoute memory r =
            _route(2, BORROW, _one(_v3(address(col), address(wethTok), 500)));
        r.debtAsset = address(wethTok);
        keeper.liquidateRoute(wflash, r);

        assertEq(coinbase.balance, 0.05 ether, "coinbase receives 10 percent of WETH profit");
        assertEq(wethTok.balanceOf(address(this)), ownerBefore + 0.45e18, "owner receives profit net of bribe");
        assertEq(wethTok.balanceOf(address(wflash)), 0, "nothing left in the bribe-enabled contract");
    }

    function testCoinbaseBribeCappedAndIgnoredForNonWethProfit() public {
        _expectRevert(
            abi.encodeCall(FlashLiquidator.setCoinbaseBribeBps, (2_001)),
            UniversalLiquidatorBase.BadBribeBps.selector
        );
        flash.setCoinbaseBribeBps(1_000);
        address coinbase = address(0xC01B);
        vm.coinbase(coinbase);
        uint256 ownerBefore = debt.balanceOf(address(this));
        _keeperLiquidate(_route(2, BORROW, _one(_v3(address(col), address(debt), 500))));
        assertEq(coinbase.balance, 0, "no ETH bribe when profit asset is not WETH");
        assertEq(debt.balanceOf(address(this)), ownerBefore + 0.5e18, "full non-WETH profit stays with owner");
    }

    function testArbitrumProviderSetConfiguresAndAaveRepaysSameTx() public {
        FlashLiquidator af = new FlashLiquidator(
            address(this), address(keeper), address(vault), address(pool), address(router), address(oracle), 10
        );
        uint8[] memory ids = new uint8[](7);
        ids[0] = 1; // Aave V3 flashLoanSimple (Arbitrum pool)
        ids[1] = 2; // Balancer V2 Vault
        ids[2] = 4; // Uniswap V3 pool
        ids[3] = 12; // Aave V3 batch flashLoan
        ids[4] = 13; // Balancer V3 Vault
        ids[5] = 3; // Morpho Blue (confirmed Arbitrum address, fork proved)
        ids[6] = 14; // Uniswap V4 PoolManager (confirmed Arbitrum address, fork proved)
        af.configureUniversal(
            UniversalLiquidatorBase.ChainSettings({
                morpho: address(0x3A0F0),
                poolManager: address(manager),
                v3Factory: address(factory),
                weth: address(wethTok),
                swapFee: 500,
                providers: ids
            })
        );
        assertTrue(af.providerEnabled(1), "Arbitrum Aave provider enabled");
        assertTrue(af.providerEnabled(2), "Arbitrum Balancer provider enabled");
        assertTrue(af.providerEnabled(4), "Arbitrum Uniswap V3 provider enabled");
        assertTrue(af.providerEnabled(12), "Arbitrum Aave batch provider enabled");
        assertTrue(af.providerEnabled(13), "Arbitrum Balancer V3 provider enabled");
        assertTrue(af.providerEnabled(3), "Arbitrum Morpho Blue provider enabled");
        assertTrue(af.providerEnabled(14), "Arbitrum Uniswap V4 PoolManager provider enabled");

        af.setMaxGasPrice(50 gwei);
        af.setMaxLoan(address(debt), 1_000e18);
        af.setMaxLoan(address(col), 1_000e18);
        af.setAllowedPool(V3_POOL, true);
        uint256 ownerBefore = debt.balanceOf(address(this));
        uint256 poolBefore = debt.balanceOf(address(pool));
        pool.setPremium(0.005e18);
        UniversalLiquidatorBase.LiquidationRoute memory r =
            _route(1, BORROW, _one(_v3(address(col), address(debt), 500)));
        keeper.liquidateRoute(af, r);
        assertEq(debt.balanceOf(address(pool)), poolBefore + BORROW + 0.005e18, "covered debt plus premium to the Pool");
        assertEq(debt.balanceOf(address(this)), ownerBefore + 0.495e18, "owner profit after premium");
        assertEq(debt.balanceOf(address(af)), 0, "Aave flash loan repaid in the same transaction");
    }

    // --- Minimal assertions ---------------------------------------------------

    function assertEq(uint256 a, uint256 b, string memory what) internal pure {
        require(a == b, what);
    }

    function assertEq(address a, address b, string memory what) internal pure {
        require(a == b, what);
    }

    function assertEq(int256 a, int256 b, string memory what) internal pure {
        require(a == b, what);
    }

    function assertEq(bytes32 a, bytes32 b, string memory what) internal pure {
        require(a == b, what);
    }

    function assertEq(bytes memory a, bytes memory b, string memory what) internal pure {
        require(keccak256(a) == keccak256(b), what);
    }

    function assertEq(bool a, bool b, string memory what) internal pure {
        require(a == b, what);
    }

    function assertTrue(bool v, string memory what) internal pure {
        require(v, what);
    }
}
