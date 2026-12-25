// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

// Audit suite for the contract that ships: contracts/FlashLiquidator.sol at
// 537f581. It lives outside contracts/ on purpose — it is not the product's test
// suite, and it must never be mistaken for one. Run it with:
//
//   FOUNDRY_TEST=tests-audit forge test
//
// The doubles are attacker-shaped: a permissionless Vault, a lender that caps
// instead of reverting, a router that keeps the difference, and a router that
// pulls less than it was approved for.

import { FlashLiquidator, UniversalLiquidatorBase } from "../contracts/FlashLiquidator.sol";

interface Vm {
    function warp(uint256 timestamp) external;
    function deal(address who, uint256 amount) external;
    function txGasPrice(uint256 gasPrice) external;
}

interface IERC20 {
    function balanceOf(address) external view returns (uint256);
    function decimals() external view returns (uint8);
    function approve(address, uint256) external returns (bool);
    function transfer(address, uint256) external returns (bool);
    function transferFrom(address, address, uint256) external returns (bool);
}

contract Token is IERC20 {
    string public symbol;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;
    uint8 public immutable decimals;

    constructor(string memory symbol_) {
        symbol = symbol_;
        decimals = 18;
    }

    function mint(address to, uint256 amount) external {
        balanceOf[to] += amount;
    }

    function approve(address spender, uint256 amount) external returns (bool) {
        allowance[msg.sender][spender] = amount;
        return true;
    }

    function transfer(address to, uint256 amount) external returns (bool) {
        require(balanceOf[msg.sender] >= amount, "balance");
        balanceOf[msg.sender] -= amount;
        balanceOf[to] += amount;
        return true;
    }

    function transferFrom(address from, address to, uint256 amount) external returns (bool) {
        require(balanceOf[from] >= amount, "balance");
        uint256 allowed = allowance[from][msg.sender];
        require(allowed >= amount, "allowance");
        if (allowed != type(uint256).max) allowance[from][msg.sender] = allowed - amount;
        balanceOf[from] -= amount;
        balanceOf[to] += amount;
        return true;
    }
}

contract Oracle {
    mapping(address => uint256) public price;

    function setPrice(address asset, uint256 p) external {
        price[asset] = p;
    }

    function getAssetPrice(address asset) external view returns (uint256) {
        return price[asset];
    }
}

/// Permissionless, like Balancer: anyone may ask it to lend, and it calls back.
contract Vault {
    uint256 public flashLoanCalls;
    bool public skipCallback;

    function setSkipCallback(bool on) external {
        skipCallback = on;
    }

    function flashLoan(address recipient, address[] calldata tokens, uint256[] calldata amounts, bytes calldata userData)
        external
    {
        flashLoanCalls += 1;
        if (skipCallback) return;
        uint256[] memory fees = new uint256[](tokens.length);
        uint256 beforeBalance = IERC20(tokens[0]).balanceOf(address(this));
        require(IERC20(tokens[0]).transfer(recipient, amounts[0]), "lend");
        FlashLiquidator(payable(recipient)).receiveFlashLoan(tokens, amounts, fees, userData);
        if (callBackTwice) {
            // A second callback in the same transaction, with the payload the
            // initiator supplied. One-shot: it must be refused.
            (bool ok,) = recipient.call(
                abi.encodeWithSignature(
                    "receiveFlashLoan(address[],uint256[],uint256[],bytes)", tokens, amounts, fees, userData
                )
            );
            secondRefused = !ok;
        }
        require(IERC20(tokens[0]).balanceOf(address(this)) >= beforeBalance, "not repaid");
    }

    /// Anyone can ask the Vault to call a recipient, with any payload: this is the
    /// permissionless path a stranger has.
    function replay(address recipient, address[] calldata tokens, uint256[] calldata amounts, bytes calldata userData)
        external
    {
        uint256[] memory fees = new uint256[](tokens.length);
        FlashLiquidator(payable(recipient)).receiveFlashLoan(tokens, amounts, fees, userData);
    }

    bool public callBackTwice;
    bool public secondRefused;

    function setCallBackTwice(bool on) external {
        callBackTwice = on;
    }
}

/// Aave V3: caps `debtToCover` at what the close factor allows, hands over
/// collateral worth `bonusBps` more than the debt it took.
contract Pool {
    Token internal debtToken;
    Token internal collateralToken;
    uint256 public bonusBps = 750;
    uint256 public cap = type(uint256).max;
    uint256 public pulled;
    uint256 public healthFactor = 9e17;

    constructor(Token debt_, Token collateral_) {
        debtToken = debt_;
        collateralToken = collateral_;
    }

    function getUserAccountData(address)
        external
        view
        returns (uint256, uint256, uint256, uint256, uint256, uint256)
    {
        return (0, 0, 0, 0, 0, healthFactor);
    }

    function setBonusBps(uint256 bps) external {
        bonusBps = bps;
    }

    function setCap(uint256 cap_) external {
        cap = cap_;
    }

    function liquidationCall(address, address, address, uint256 debtToCover, bool) external {
        uint256 take = debtToCover > cap ? cap : debtToCover;
        require(take > 0, "nothing to cover");
        require(debtToken.transferFrom(msg.sender, address(this), take), "pull debt");
        pulled = take;
        collateralToken.mint(msg.sender, (take * (10_000 + bonusBps)) / 10_000);
    }
}

/// SwapRouter02 shape. `keepTheDifference` makes it return exactly the minimum
/// the liquidation demanded and keep everything else, which is what an operator
/// routing through its own pool does.
contract Router {
    Token internal collateralToken;
    Token internal debtToken;
    uint256 public rateNum = 1;
    uint256 public rateDen = 1;
    bool public keepTheDifference;
    bool public underPull;
    uint256 public lastDeadline;
    uint256 public multicalls;
    bytes public reenterWith;
    address public liquidator;

    constructor(Token collateral_, Token debt_) {
        collateralToken = collateral_;
        debtToken = debt_;
    }

    function setKeepTheDifference(bool on) external {
        keepTheDifference = on;
    }

    function setUnderPull(bool on) external {
        underPull = on;
    }

    /// A route that ignores `amountOutMinimum` entirely.
    bool public ignoreMinimum;

    function setIgnoreMinimum(bool on) external {
        ignoreMinimum = on;
    }

    function setRate(uint256 num, uint256 den) external {
        rateNum = num;
        rateDen = den;
    }

    function setReenter(bytes calldata userData, address liquidator_) external {
        reenterWith = userData;
        liquidator = liquidator_;
    }

    function multicall(uint256 deadline, bytes[] calldata data) external payable returns (bytes[] memory results) {
        require(block.timestamp <= deadline, "Transaction too old");
        lastDeadline = deadline;
        multicalls += 1;
        if (reenterWith.length > 0) {
            address[] memory tokens = new address[](1);
            uint256[] memory amounts = new uint256[](1);
            uint256[] memory fees = new uint256[](1);
            // Must be refused: the initiation hash was consumed before any external call.
            (bool reentered,) = liquidator.call(
                abi.encodeWithSignature(
                    "receiveFlashLoan(address[],uint256[],uint256[],bytes)", tokens, amounts, fees, reenterWith
                )
            );
            require(!reentered, "reentrant callback was accepted");
        }
        results = new bytes[](data.length);
        for (uint256 i = 0; i < data.length; i++) {
            (bool ok, bytes memory result) = address(this).delegatecall(data[i]);
            require(ok, "multicall failed");
            results[i] = result;
        }
    }

    struct ExactInputParams {
        bytes path;
        address recipient;
        uint256 amountIn;
        uint256 amountOutMinimum;
    }

    function exactInput(ExactInputParams calldata p) external returns (uint256) {
        uint256 pulled = underPull ? p.amountIn / 2 : p.amountIn;
        require(collateralToken.transferFrom(msg.sender, address(this), pulled), "pull collateral");
        uint256 out = (pulled * rateNum) / rateDen;
        if (keepTheDifference) out = p.amountOutMinimum;
        if (ignoreMinimum) out = pulled;
        if (!ignoreMinimum) require(out >= p.amountOutMinimum, "Too little received");
        require(debtToken.transfer(p.recipient, out), "pay debt");
        return out;
    }
}

/// A stranger: holds no role, calls the public surface.
contract Actor {
    function callLiquidate(address target, UniversalLiquidatorBase.Params calldata p) external {
        FlashLiquidator(payable(target)).liquidate(p);
    }

    function callRescue(address target, address token, address to, uint256 amount) external {
        FlashLiquidator(payable(target)).rescueToken(token, to, amount);
    }

    function callSetPathAllowed(address target, bytes calldata path, bool allowed) external {
        FlashLiquidator(payable(target)).setPathAllowed(path, allowed);
    }

    function callSetSwapTarget(address target, address who, bool allowed) external {
        FlashLiquidator(payable(target)).setSwapTarget(who, allowed);
    }

    function callRescueETH(address target, address to, uint256 amount) external {
        FlashLiquidator(payable(target)).rescueETH(to, amount);
    }
}

/// An owner that tries to re-enter `rescueETH` while it is receiving the first
/// transfer. With the transient lock removed the second transfer succeeds and
/// drains the contract; with the lock it is refused with `Reentrancy`.
contract ReentrantOwner {
    address public target;
    uint256 public reenterAmount;
    bool public armed;
    bool public innerOk;
    bytes4 public innerSelector;

    receive() external payable {
        if (armed) {
            armed = false;
            (bool ok, bytes memory data) =
                target.call(abi.encodeWithSelector(FlashLiquidator.rescueETH.selector, address(this), reenterAmount));
            innerOk = ok;
            if (data.length >= 4) {
                bytes4 sel;
                assembly {
                    sel := mload(add(data, 32))
                }
                innerSelector = sel;
            }
        }
    }

    function arm(address target_, uint256 amount_) external {
        target = target_;
        reenterAmount = amount_;
        armed = true;
    }

    function startRescue(uint256 amount_) external {
        FlashLiquidator(payable(target)).rescueETH(address(this), amount_);
    }
}

contract FlashLiquidatorCanonicalAudit {
    Vm internal constant vm = Vm(0x7109709ECfa91a80626fF3989D68f67F5b1DD12D);

    Token internal debt;
    Token internal collateral;
    Vault internal vault;
    Pool internal pool;
    Router internal router;
    Oracle internal oracle;
    FlashLiquidator internal liquidator;

    uint256 internal constant PRICE = 1e8;
    /// deploy.ts ships 500 bps of the seized value as the owner's floor.
    uint256 internal constant MIN_PROFIT_BPS = 500;
    uint256 internal constant DEBT = 100e18;
    address internal constant BORROWER = address(0xBEEF);
    address internal operator = address(0x0B0B);

    function setUp() public {
        debt = new Token("DEBT");
        collateral = new Token("COLL");
        vault = new Vault();
        pool = new Pool(debt, collateral);
        router = new Router(collateral, debt);
        oracle = new Oracle();
        oracle.setPrice(address(debt), PRICE);
        oracle.setPrice(address(collateral), PRICE);

        // Owner and operator are constructor arguments; the test contract deploys
        // and keeps the owner role, the hot key is the operator.
        liquidator = new FlashLiquidator(
            address(this), operator, address(vault), address(pool), address(router), address(oracle), MIN_PROFIT_BPS
        );

        debt.mint(address(vault), 1_000_000e18);
        // The attacker's own liquidity, so the pool can hand over collateral and
        // the router can pay out what it swaps into.
        collateral.mint(address(pool), 10_000_000e18);
        debt.mint(address(router), 10_000_000e18);
        // v2 shape: the swap runs only on a path the owner allowed.
        liquidator.setPathAllowed(_path(), true);
        liquidator.setMaxLoan(address(debt), type(uint256).max);
        liquidator.setMaxGasPrice(type(uint256).max);
    }

    /// The packed path every test here swaps through.
    function _path() internal view returns (bytes memory) {
        return abi.encodePacked(address(collateral), uint24(3000), address(debt));
    }

    function params(uint256 debtToCover, uint256 deadline) internal view returns (UniversalLiquidatorBase.Params memory) {
        return paramsWithPath(_path(), debtToCover, deadline);
    }

    function paramsWithPath(bytes memory path, uint256 debtToCover, uint256 deadline)
        internal
        view
        returns (UniversalLiquidatorBase.Params memory)
    {
        return UniversalLiquidatorBase.Params({
            collateralAsset: address(collateral),
            debtAsset: address(debt),
            user: BORROWER,
            debtToCover: debtToCover,
            swapPath: path,
            deadline: deadline
        });
    }

    /// 1. The callback cannot be driven by anyone who did not initiate it.
    function testAudit_StrangerCannotDriveTheCallback() public {
        address[] memory tokens = new address[](1);
        tokens[0] = address(debt);
        uint256[] memory amounts = new uint256[](1);
        amounts[0] = DEBT;

        (bool ok, bytes memory data) = address(vault).call(
            abi.encodeWithSignature(
                "replay(address,address[],uint256[],bytes)",
                address(liquidator),
                tokens,
                amounts,
                abi.encode(params(DEBT, block.timestamp + 300))
            )
        );
        require(!ok, "a callback with no initiation was accepted");
        require(_selector(data) == UniversalLiquidatorBase.NotPending.selector, "wrong refusal for an uninitiated callback");
    }

    /// 1b. A payload that was already consumed cannot be replayed, and a second
    ///     callback inside the same transaction is refused.
    function testAudit_PayloadIsOneShot() public {
        liquidator.setOperator(address(this));
        UniversalLiquidatorBase.Params memory p = params(DEBT, block.timestamp + 300);
        liquidator.liquidate(p);

        address[] memory tokens = new address[](1);
        tokens[0] = address(debt);
        uint256[] memory amounts = new uint256[](1);
        amounts[0] = DEBT;

        (bool ok, bytes memory data) = address(vault).call(
            abi.encodeWithSignature(
                "replay(address,address[],uint256[],bytes)", address(liquidator), tokens, amounts, abi.encode(p)
            )
        );
        require(!ok, "a consumed payload was replayed");
        require(_selector(data) == UniversalLiquidatorBase.NotPending.selector, "wrong refusal for a replayed payload");

        // And the Vault cannot drive a second callback inside one initiation.
        vault.setCallBackTwice(true);
        liquidator.liquidate(params(DEBT, block.timestamp + 300));
        require(vault.secondRefused(), "a second callback in the same transaction was accepted");
    }

    /// 1c. A reentrant callback during the swap is refused: the router is not the
    ///     Vault. (The one-shot hash is additionally already zero at that point.)
    function testAudit_ReentryFromTheSwapIsRefused() public {
        router.setReenter(abi.encode(params(DEBT, block.timestamp + 300)), address(liquidator));
        liquidator.setOperator(address(this));
        liquidator.liquidate(params(DEBT, block.timestamp + 300));
        // Reaching here means the router's reentrant callback was rejected; the
        // swap itself still completed.
        require(router.multicalls() == 1, "the swap did not run");
    }

    /// 1d. The pause stops the callback as well as the front door.
    function testAudit_PausedIsCheckedInTheCallbackToo() public {
        liquidator.setOperator(address(this));
        liquidator.setPaused(true);
        address[] memory tokens = new address[](1);
        tokens[0] = address(debt);
        uint256[] memory amounts = new uint256[](1);
        amounts[0] = DEBT;

        (bool ok, bytes memory data) = address(vault).call(
            abi.encodeWithSignature(
                "replay(address,address[],uint256[],bytes)",
                address(liquidator),
                tokens,
                amounts,
                abi.encode(params(DEBT, block.timestamp + 300))
            )
        );
        require(!ok, "a paused contract accepted a callback");
        // Paused is checked after the hash, so an uninitiated callback is NotPending.
        require(_selector(data) == UniversalLiquidatorBase.NotPending.selector, "pause was not reached");
    }

    /// 2. Revoking the operator stops value movement, not just one entry point.
    function testAudit_RevokedOperatorCannotMoveValue() public {
        Actor hot = new Actor();
        liquidator.setOperator(address(hot));
        // The hot key can liquidate while it holds the role.
        hot.callLiquidate(address(liquidator), params(DEBT, block.timestamp + 300));
        // Revoked: the same key can no longer move value.
        liquidator.setOperator(address(0));
        (bool ok,) = address(hot).call(
            abi.encodeWithSelector(Actor.callLiquidate.selector, address(liquidator), params(DEBT, block.timestamp + 300))
        );
        require(!ok, "a revoked operator started a liquidation");
        // And a stranger never could: the Vault is permissionless, so this is the only door.
        Actor stranger = new Actor();
        (bool ok2,) = address(stranger).call(
            abi.encodeWithSelector(Actor.callLiquidate.selector, address(liquidator), params(DEBT, block.timestamp + 300))
        );
        require(!ok2, "a stranger started a liquidation");
    }

    /// 5. Stranded tokens are not takeable: rescue is owner-only.
    function testAudit_StrangerCannotTakeStrandedTokens() public {
        collateral.mint(address(liquidator), 5e18);
        Actor stranger = new Actor();
        (bool ok,) = address(stranger).call(
            abi.encodeWithSelector(Actor.callRescue.selector, address(liquidator), address(collateral), address(stranger), 5e18)
        );
        require(!ok, "a stranger rescued stranded tokens");
        require(collateral.balanceOf(address(liquidator)) == 5e18, "stranded collateral moved");
    }

    /// 8. A stolen operator key used to choose where the collateral went. Now it
    ///    can only use an owner-allowed path, and it cannot allow one itself.
    function testAudit_HostileRouteIsConfinedToTheAllowedPath() public {
        liquidator.setOperator(address(this));

        bytes memory hostile = abi.encodePacked(address(collateral), uint24(500), address(debt));
        (bool ok, bytes memory data) = address(liquidator).call(
            abi.encodeWithSelector(
                FlashLiquidator.liquidate.selector, paramsWithPath(hostile, DEBT, block.timestamp + 300)
            )
        );
        require(!ok, "an unallowed path was executed");
        require(_selector(data) == UniversalLiquidatorBase.PathNotAllowed.selector, "unallowed path refused for the wrong reason");

        // The operator cannot add the path either: the setter is the owner's.
        Actor hot = new Actor();
        (bool allowed,) = address(hot).call(
            abi.encodeWithSelector(Actor.callSetPathAllowed.selector, address(liquidator), hostile, true)
        );
        require(!allowed, "the operator allowed its own path");

        // The allowed path still works, so the refusal is the confinement, not a
        // broken contract.
        liquidator.liquidate(params(DEBT, block.timestamp + 300));
        require(debt.balanceOf(address(this)) > 0, "the allowed path did not settle");
    }

    /// 8b. A hostile route on an allowed path still has to deliver the floor to
    ///     the contract, and the floor is measured on what arrives.
    function testAudit_HostileRouteOnAnAllowedPathStillPaysTheFloor() public {
        liquidator.setOperator(address(this));
        router.setKeepTheDifference(true);
        uint256 ownerBefore = debt.balanceOf(address(this));

        liquidator.liquidate(params(DEBT, block.timestamp + 300));

        // 100 repaid at a 750 bps bonus seizes 107.5; the floor is 500 bps of the
        // 100 of debt the Pool repaid, not of the seized value.
        uint256 seized = (DEBT * 10_750) / 10_000;
        uint256 floor = (DEBT * MIN_PROFIT_BPS) / 10_000;
        uint256 routerDebtBefore = debt.balanceOf(address(router));
        require(debt.balanceOf(address(this)) - ownerBefore == floor, "the owner did not get exactly the floor");
        require(collateral.balanceOf(address(router)) == seized, "the route did not keep the collateral");
        require(debt.balanceOf(address(router)) == routerDebtBefore, "the route kept debt it should have paid");
    }

    receive() external payable {}

    /// 6 (fixed). A stolen operator key can no longer size a liquidation past the
    ///    owner's per-asset cap. At the cap the money still moves; above it the
    ///    call is refused by name and no balance changes.
    function testAudit_OnChainCapBlocksOversizedRequest() public {
        liquidator.setOperator(address(this));
        liquidator.setMaxLoan(address(debt), DEBT);
        uint256 ownerBefore = debt.balanceOf(address(this));
        uint256 vaultBefore = debt.balanceOf(address(vault));

        (bool ok, bytes memory data) = address(liquidator).call(
            abi.encodeWithSelector(FlashLiquidator.liquidate.selector, params(DEBT + 1, block.timestamp + 300))
        );
        require(!ok, "an oversized request passed the cap");
        require(_selector(data) == UniversalLiquidatorBase.AboveTradeCap.selector, "wrong cap refusal");
        require(debt.balanceOf(address(this)) == ownerBefore, "owner balance moved on a refused call");
        require(debt.balanceOf(address(vault)) == vaultBefore, "vault balance moved on a refused call");

        liquidator.setMaxLoan(address(debt), 0);
        (ok, data) = address(liquidator).call(
            abi.encodeWithSelector(FlashLiquidator.liquidate.selector, params(DEBT, block.timestamp + 300))
        );
        require(!ok && _selector(data) == UniversalLiquidatorBase.CapUnset.selector, "unset cap was not refused");

        liquidator.setMaxLoan(address(debt), DEBT);
        liquidator.liquidate(params(DEBT, block.timestamp + 300));
        require(debt.balanceOf(address(this)) == ownerBefore + 7.5e18, "the capped call did not pay the owner");
    }

    /// The front-door pause refuses before requesting the loan, so a paused
    /// contract never calls the Vault at all.
    function testAudit_PausedFrontDoorDoesNotRequestLoan() public {
        liquidator.setOperator(address(this));
        liquidator.setPaused(true);
        vault.setSkipCallback(true);
        uint256 callsBefore = vault.flashLoanCalls();
        (bool ok, bytes memory data) = address(liquidator).call(
            abi.encodeWithSelector(FlashLiquidator.liquidate.selector, params(DEBT, block.timestamp + 300))
        );
        require(!ok && _selector(data) == UniversalLiquidatorBase.Paused.selector, "paused front door did not say Paused");
        require(vault.flashLoanCalls() == callsBefore, "paused front door still requested a loan");
        require(pool.pulled() == 0, "paused front door reached the pool");
    }

    /// The gas-price cap is checked before the loan: zero refuses everything,
    /// above the cap is refused by name, and at the cap the liquidation settles.
    function testAudit_GasCapBlocksUnsetAndAboveCap() public {
        liquidator.setOperator(address(this));
        liquidator.setMaxGasPrice(0);
        (bool ok, bytes memory data) = address(liquidator).call(
            abi.encodeWithSelector(FlashLiquidator.liquidate.selector, params(DEBT, block.timestamp + 300))
        );
        require(!ok && _selector(data) == UniversalLiquidatorBase.GasCapUnset.selector, "unset gas cap was not refused");

        liquidator.setMaxGasPrice(100);
        vm.txGasPrice(101);
        (ok, data) = address(liquidator).call(
            abi.encodeWithSelector(FlashLiquidator.liquidate.selector, params(DEBT, block.timestamp + 300))
        );
        require(!ok && _selector(data) == UniversalLiquidatorBase.GasPriceAboveCap.selector, "gas above cap was not refused");
        require(debt.balanceOf(address(this)) == 0, "owner was paid above the gas cap");

        vm.txGasPrice(100);
        uint256 ownerBefore = debt.balanceOf(address(this));
        liquidator.liquidate(params(DEBT, block.timestamp + 300));
        require(debt.balanceOf(address(this)) == ownerBefore + 7.5e18, "the call at the gas cap did not pay");
        vm.txGasPrice(0);
    }

    /// Forced ETH is recoverable by the owner only, works while paused, and the
    /// contract keeps no balance afterwards.
    function testAudit_RescueEthIsOwnerOnlyAndWorksWhilePaused() public {
        vm.deal(address(liquidator), 2 ether);
        Actor actor = new Actor();

        (bool ok, bytes memory data) =
            address(actor).call(abi.encodeWithSelector(Actor.callRescueETH.selector, address(liquidator), address(actor), 1 ether));
        require(!ok && _selector(data) == UniversalLiquidatorBase.NotOwner.selector, "a stranger rescued ETH");
        require(address(liquidator).balance == 2 ether, "stranger moved ETH");

        (ok, data) = address(liquidator).call(
            abi.encodeWithSelector(FlashLiquidator.rescueETH.selector, address(this), 0)
        );
        require(!ok && _selector(data) == UniversalLiquidatorBase.NothingToRescue.selector, "zero rescue was accepted");
        (ok, data) = address(liquidator).call(
            abi.encodeWithSelector(FlashLiquidator.rescueETH.selector, address(this), 3 ether)
        );
        require(!ok && _selector(data) == UniversalLiquidatorBase.NothingToRescue.selector, "over-balance rescue was accepted");

        liquidator.setPaused(true);
        uint256 beforeBalance = address(this).balance;
        liquidator.rescueETH(address(this), 1 ether);
        require(address(this).balance == beforeBalance + 1 ether, "owner could not rescue ETH while paused");
        require(address(liquidator).balance == 1 ether, "the contract kept the rescued ETH");
        liquidator.setPaused(false);
    }

    /// The reentrancy lock refuses a second value-moving call from the ETH
    /// recipient; without it the inner rescue drains the second ether.
    function testAudit_RescueEthReentrancyIsRefused() public {
        ReentrantOwner reentrantOwner = new ReentrantOwner();
        FlashLiquidator fresh = new FlashLiquidator(
            address(reentrantOwner),
            address(0x0B0B),
            address(vault),
            address(pool),
            address(router),
            address(oracle),
            MIN_PROFIT_BPS
        );
        vm.deal(address(fresh), 2 ether);
        reentrantOwner.arm(address(fresh), 1 ether);
        reentrantOwner.startRescue(1 ether);

        require(!reentrantOwner.innerOk(), "the reentrant rescue succeeded");
        require(
            reentrantOwner.innerSelector() == UniversalLiquidatorBase.Reentrancy.selector,
            "the reentrant rescue was refused for the wrong reason"
        );
        require(address(fresh).balance == 1 ether, "the second ether left the contract");
        require(address(reentrantOwner).balance == 1 ether, "the owner received the wrong amount");
    }

    /// 5 (L-1, closed). A route that pulls less than it was approved for used to
    ///      leave a live allowance to the router. The contract now revokes it.
    function testAudit_RouterAllowanceIsZeroedAfterTheSwap() public {
        liquidator.setOperator(address(this));
        router.setUnderPull(true);
        router.setRate(3, 1); // enough output to clear the floor while pulling half
        liquidator.liquidate(params(DEBT, block.timestamp + 300));
        uint256 left = collateral.allowance(address(liquidator), address(router));
        require(left == 0, "an unspent router allowance survived the swap");
    }

    /// 4 (M-3, fixed). v1 measured the floor as a fraction of the seized value, so
    ///    a bonus at or below it could never be liquidated. v2 measures it as a
    ///    fraction of the debt the Pool repaid, so a 5% bonus clears a 5% floor
    ///    exactly.
    function testAudit_CheapBonusNowClearsTheDebtFloor() public {
        liquidator.setOperator(address(this));
        pool.setBonusBps(500); // 5% bonus, 5% floor of the debt repaid
        uint256 ownerBefore = debt.balanceOf(address(this));
        uint256 vaultBefore = debt.balanceOf(address(vault));

        liquidator.liquidate(params(DEBT, block.timestamp + 300));

        require(debt.balanceOf(address(this)) == ownerBefore + 5e18, "the owner did not get the floor");
        require(debt.balanceOf(address(vault)) == vaultBefore, "the Vault was not repaid in full");
        require(debt.balanceOf(address(liquidator)) == 0, "the contract kept debt");
    }

    /// 4. A router that lies about `amountOutMinimum` is caught by the balance
    ///    check after the swap: the floor does not depend on the route's honesty.
    function testAudit_DishonestRouteIsCaughtByTheBalanceCheck() public {
        liquidator.setOperator(address(this));
        pool.setBonusBps(300); // 103 seized against 100 + 5 of floor: cannot clear it
        router.setIgnoreMinimum(true);
        (bool ok, bytes memory data) = address(liquidator).call(
            abi.encodeWithSelector(FlashLiquidator.liquidate.selector, params(DEBT, block.timestamp + 300))
        );
        require(!ok, "a route that ignored the minimum cleared the floor");
        require(_selector(data) == UniversalLiquidatorBase.NotProfitable.selector, "refused for the wrong reason");
    }

    /// 4. The deadline is enforced twice and handed to the router, and an expired
    ///    payload is refused before the loan is requested.
    function testAudit_DeadlineIsEnforcedAndPassedThrough() public {
        liquidator.setOperator(address(this));
        uint256 deadline = block.timestamp + 300;
        liquidator.liquidate(params(DEBT, deadline));
        require(router.lastDeadline() == deadline, "the router did not receive the deadline");

        vm.warp(deadline + 1);
        (bool ok, bytes memory data) = address(liquidator).call(
            abi.encodeWithSelector(FlashLiquidator.liquidate.selector, params(DEBT, deadline))
        );
        require(!ok, "an expired payload was executed");
        require(_selector(data) == UniversalLiquidatorBase.DeadlineExpired.selector, "wrong refusal for an expired payload");
    }

    /// 3. Profit that nobody received cannot be reported: the event's profit is the
    ///    balance left after the Vault is repaid, and it is transferred first.
    function testAudit_ProfitIsPaidNotJustReported() public {
        liquidator.setOperator(address(this));
        uint256 ownerBefore = debt.balanceOf(address(this));
        liquidator.liquidate(params(DEBT, block.timestamp + 300));
        require(debt.balanceOf(address(this)) > ownerBefore, "no profit arrived");
        require(debt.balanceOf(address(liquidator)) == 0, "the contract kept debt");
        require(collateral.balanceOf(address(liquidator)) == 0, "the contract kept collateral");
    }

    function _selector(bytes memory data) internal pure returns (bytes4 sel) {
        if (data.length < 4) return bytes4(0);
        assembly {
            sel := mload(add(data, 32))
        }
    }
}
