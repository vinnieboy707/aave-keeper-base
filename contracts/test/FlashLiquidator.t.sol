// SPDX-License-Identifier: MIT
// PURPOSE: Solidity source Flash Liquidator.t for aave-keeper-base.
pragma solidity ^0.8.24;

import { FlashLiquidator, UniversalLiquidatorBase } from "../FlashLiquidator.sol";

// No forge-std: these tests use plain require() and low-level calls, so the
// suite has no dependency that could silently change between runs.

interface IERC20 {
    function balanceOf(address) external view returns (uint256);
    function allowance(address, address) external view returns (uint256);
    function decimals() external view returns (uint8);
    function approve(address, uint256) external returns (bool);
    function transfer(address, uint256) external returns (bool);
    function transferFrom(address, address, uint256) external returns (bool);
}

contract MockToken is IERC20 {
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    function decimals() external pure returns (uint8) {
        return 18;
    }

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

/// Aave prices are 8-decimal USD on Base. Both mock assets are 18 decimals, so
/// the floor is `seized * price / 1e18`, scaled back into debt units.
contract MockOracle {
    mapping(address => uint256) public price;

    function setPrice(address asset, uint256 price8) external {
        price[asset] = price8;
    }

    function getAssetPrice(address asset) external view returns (uint256) {
        return price[asset];
    }
}

interface IFlashLoanRecipient {
    function receiveFlashLoan(
        address[] calldata tokens,
        uint256[] calldata amounts,
        uint256[] calldata feeAmounts,
        bytes calldata userData
    ) external;
}

/// Lets the test contract act as the owner *in the middle* of a flash loan, so
/// the callback's own pause check can be exercised: `liquidate` passes its
/// entry check, then the hook pauses before the Vault invokes the callback.
interface IFlashHook {
    function onFlashLoanCallback(address target) external;
}

/// Mirrors the Balancer Vault: lends, invokes the callback, then demands repayment.
/// `flashLoan` is deliberately permissionless, exactly like the real Vault, so the
/// third-party tests call it from an address with no privileges.
contract MockVault {
    uint256 public feePerLoan;
    address public hook;
    /// Report one more token to the callback than was lent, the way a Vault that
    /// disagreed with the request would. Used to prove the `BadRoute` guard.
    bool public mangleAmount;
    /// Call back with an empty fee array, the way a Vault that disagreed about the
    /// token count would. Used to prove the `BadRoute` length guard.
    bool public dropFees;

    function setFee(uint256 fee) external {
        feePerLoan = fee;
    }

    function setDropFees(bool on) external {
        dropFees = on;
    }

    function setHook(address hook_) external {
        hook = hook_;
    }

    function setMangleAmount(bool on) external {
        mangleAmount = on;
    }

    function flashLoan(
        address recipient,
        address[] calldata tokens,
        uint256[] calldata amounts,
        bytes calldata userData
    ) external {
        require(tokens.length == 1, "SINGLE_TOKEN_ONLY");
        uint256 before = IERC20(tokens[0]).balanceOf(address(this));

        uint256[] memory fees = new uint256[](dropFees ? 0 : 1);
        if (!dropFees) fees[0] = feePerLoan;
        uint256[] memory reported = new uint256[](1);
        reported[0] = amounts[0] + (mangleAmount ? 1 : 0);

        IERC20(tokens[0]).transfer(recipient, amounts[0]);

        if (hook != address(0)) {
            IFlashHook(hook).onFlashLoanCallback(recipient);
        }

        IFlashLoanRecipient(recipient).receiveFlashLoan(tokens, reported, fees, userData);

        require(IERC20(tokens[0]).balanceOf(address(this)) >= before, "LOAN_NOT_REPAID");
    }
}

/// Mirrors the Aave Pool: takes the repaid debt and hands over collateral.
/// `cap` models the close factor: Aave reduces `debtToCover` instead of reverting.
contract MockPool {
    address public immutable collateral;
    address public immutable debt;
    uint256 public seized;
    uint256 public cap = type(uint256).max;
    bool public called;
    address public lastUser;
    uint256 public lastDebtToCover;
    /// The allowance the Pool saw before it pulled, and the flag the liquidator
    /// asked for. Recorded so a test can prove both without reading token state.
    uint256 public allowanceSeen;
    bool public lastReceiveAToken;
    /// Aave health factor, 1e18 = 1.00. Default is unhealthy so happy-path tests
    /// reach the Pool; a test sets it to 1e18 or above to prove the early revert.
    uint256 public healthFactor = 9e17;

    constructor(address collateral_, address debt_) {
        collateral = collateral_;
        debt = debt_;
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

    function setSeized(uint256 amount) external {
        seized = amount;
    }

    function setCap(uint256 cap_) external {
        cap = cap_;
    }

    function liquidationCall(
        address collateralAsset,
        address debtAsset,
        address user,
        uint256 debtToCover,
        bool receiveAToken
    ) external {
        require(collateralAsset == collateral && debtAsset == debt, "WRONG_ASSETS");
        uint256 take = debtToCover > cap ? cap : debtToCover;
        // Aave pulls the repaid debt itself, so the allowance is what makes this
        // transfer possible. Asserting it on the mock is the only place the test
        // can see the difference between "approved" and "approved for less".
        allowanceSeen = IERC20(debt).allowance(msg.sender, address(this));
        lastReceiveAToken = receiveAToken;
        IERC20(debt).transferFrom(msg.sender, address(this), take);
        IERC20(collateral).transfer(msg.sender, seized);

        called = true;
        lastUser = user;
        lastDebtToCover = take;
    }
}

/// Mirrors SwapRouter02::exactInput, including the amountOutMinimum check.
contract MockRouter {
    address public immutable collateral;
    address public immutable debt;
    uint256 public rateNum = 1;
    uint256 public rateDen = 1;
    /// Fraction of `amountIn` the route actually pulls. SwapRouter02 pulls exactly
    /// `amountIn`; a route that pulls less is what would leave a live allowance.
    uint256 public pullNum = 1;
    uint256 public pullDen = 1;
    bytes public lastPath;
    uint256 public lastDeadline;
    uint256 public multicalls;
    /// A router that returns less than the minimum it was given. No deployed
    /// router does this; the flag proves the contract's own guard, not the
    /// router's, when the output cannot cover principal plus fee.
    bool public skipsMinimum;

    struct ExactInputParams {
        bytes path;
        address recipient;
        uint256 amountIn;
        uint256 amountOutMinimum;
    }

    constructor(address collateral_, address debt_) {
        collateral = collateral_;
        debt = debt_;
    }

    /// Output per unit of input, as a fraction. 1/2 means the swap returns half.
    function setRate(uint256 num, uint256 den) external {
        rateNum = num;
        rateDen = den;
    }

    /// Fraction of `amountIn` the route pulls. 1/2 pulls half, as a router that
    /// under-consumes its allowance would.
    function setPull(uint256 num, uint256 den) external {
        pullNum = num;
        pullDen = den;
    }

    function setSkipsMinimum(bool value) external {
        skipsMinimum = value;
    }

    /// SwapRouter02 enforces a deadline only here, not in ExactInputParams.
    function multicall(uint256 deadline, bytes[] calldata data) external payable returns (bytes[] memory results) {
        require(block.timestamp <= deadline, "Transaction too old");
        lastDeadline = deadline;
        multicalls += 1;
        results = new bytes[](data.length);
        for (uint256 i = 0; i < data.length; i++) {
            (bool ok, bytes memory result) = address(this).delegatecall(data[i]);
            require(ok, "multicall failed");
            results[i] = result;
        }
    }

    function exactInput(ExactInputParams calldata p) external returns (uint256) {
        lastPath = p.path;
        uint256 pulled = (p.amountIn * pullNum) / pullDen;
        IERC20(collateral).transferFrom(msg.sender, address(this), pulled);
        uint256 out = (pulled * rateNum) / rateDen;
        if (!skipsMinimum) require(out >= p.amountOutMinimum, "Too little received");
        IERC20(debt).transfer(p.recipient, out);
        return out;
    }
}

/// Stands in for a stranger, a compromised operator, or a revoked keeper: any
/// caller that is not the owner and not the current operator.
contract Actor {
    function callLiquidate(FlashLiquidator target, UniversalLiquidatorBase.Params calldata p) external {
        target.liquidate(p);
    }

    function callSetOperator(FlashLiquidator target, address who) external {
        target.setOperator(who);
    }

    function callSetPaused(FlashLiquidator target, bool value) external {
        target.setPaused(value);
    }

    function callSetMinProfitBps(FlashLiquidator target, uint256 bps) external {
        target.setMinProfitBps(bps);
    }

    function callRescue(FlashLiquidator target, address token, address to, uint256 amount) external {
        target.rescueToken(token, to, amount);
    }

    function callSetPathAllowed(FlashLiquidator target, bytes calldata path, bool allowed) external {
        target.setPathAllowed(path, allowed);
    }

    function callSetSwapTarget(FlashLiquidator target, address who, bool allowed) external {
        target.setSwapTarget(who, allowed);
    }

    /// Drives the permissionless Vault entry point with parameters of its own
    /// choosing, the exact shape of the third-party callback attack.
    function callFlashLoan(MockVault vault, address recipient, address token, uint256 amount, bytes calldata data)
        external
    {
        address[] memory tokens = new address[](1);
        tokens[0] = token;
        uint256[] memory amounts = new uint256[](1);
        amounts[0] = amount;
        vault.flashLoan(recipient, tokens, amounts, data);
    }
}

interface Vm {
    struct Log {
        bytes32[] topics;
        bytes data;
        address emitter;
    }

    function recordLogs() external;
    function getRecordedLogs() external returns (Log[] memory);
    function warp(uint256 timestamp) external;
    function getBlockTimestamp() external view returns (uint256);
    function expectRevert(bytes calldata revertData) external;
}

contract FlashLiquidatorTest {
    MockToken internal debt;
    MockToken internal collateral;
    MockVault internal vault;
    MockPool internal pool;
    MockRouter internal router;
    MockOracle internal oracle;
    FlashLiquidator internal liquidator;

    /// 8-decimal USD, like the Aave oracle on Base. 1 USD per token.
    uint256 internal constant PRICE = 1e8;
    uint256 internal constant MIN_PROFIT_BPS = 500;
    uint256 internal constant DEBT_TO_COVER = 100e18;
    uint256 internal constant SEIZED = 110e18;
    address internal constant BORROWER = address(0xBEEF);
    /// The cold wallet that owns every deployment in this suite, and the hot key
    /// it delegates liquidation to. The test contract is the deployer and holds
    /// neither role unless a test says so.
    address internal constant COLD_OWNER = address(0xC01D);
    address internal constant HOT_OPERATOR = address(0xB0B);

    /// keccak256("Liquidated(address,address,address,uint256,uint256,uint256,uint256)")
    bytes32 internal constant LIQUIDATED_TOPIC =
        keccak256("Liquidated(address,address,address,uint256,uint256,uint256,uint256)");

    Vm internal constant vm = Vm(0x7109709ECfa91a80626fF3989D68f67F5b1DD12D);

    constructor() {
        debt = new MockToken();
        collateral = new MockToken();
        vault = new MockVault();
        pool = new MockPool(address(collateral), address(debt));
        router = new MockRouter(address(collateral), address(debt));
        oracle = new MockOracle();
        oracle.setPrice(address(debt), PRICE);
        oracle.setPrice(address(collateral), PRICE);
        liquidator = new FlashLiquidator(
            address(this),
            HOT_OPERATOR,
            address(vault),
            address(pool),
            address(router),
            address(oracle),
            MIN_PROFIT_BPS
        );

        debt.mint(address(vault), 1000e18);
        debt.mint(address(router), 1000e18);
        collateral.mint(address(pool), 1000e18);
        pool.setSeized(SEIZED);
        // v2 gates the swap on an owner allowlist. This suite's routes all use the
        // one-byte path; each refusal test names its own path instead.
        liquidator.setPathAllowed(PATH, true);
        liquidator.setMaxLoan(address(debt), type(uint256).max);
        liquidator.setMaxGasPrice(type(uint256).max);
    }

    /// The packed path every test in this suite swaps through.
    bytes internal constant PATH = hex"00";

    /// Owner hook the mock Vault calls before the callback, used to prove the
    /// callback re-checks the pause after `liquidate` has already passed it.
    function onFlashLoanCallback(address target) external {
        require(msg.sender == address(vault), "hook caller is not the vault");
        FlashLiquidator(payable(target)).setPaused(true);
    }

    /// A second deployment with roles the test chooses, over the same mocks.
    function _deployWith(address owner_, address operator_) internal returns (FlashLiquidator) {
        return new FlashLiquidator(
            owner_, operator_, address(vault), address(pool), address(router), address(oracle), MIN_PROFIT_BPS
        );
    }

    /// The owner is the constructor's argument, not whoever deployed. This is what
    /// lets the keeper host's hot key sign the deployment while the cold wallet
    /// stays the only admin and the only payee.
    function testOwnerIsTheConstructorArgument() public {
        FlashLiquidator fresh = _deployWith(COLD_OWNER, HOT_OPERATOR);

        require(fresh.owner() == COLD_OWNER, "owner was not the constructor argument");
        require(fresh.operator() == HOT_OPERATOR, "operator was not the constructor argument");
        require(fresh.owner() != address(this), "the deployer became the owner");
        require(fresh.operator() != address(this), "the deployer became the operator");
        require(fresh.minProfitBps() == MIN_PROFIT_BPS, "profit floor was not set");
        require(!fresh.paused(), "deployed paused");
        require(fresh.pending() == bytes32(0), "a pending hash survived deployment");
    }

    /// A zero owner would give the contract to nobody: every profit transfer and
    /// every admin call would fail closed with no way to name an owner later.
    function testZeroOwnerIsRefused() public {
        vm.expectRevert(abi.encodeWithSelector(UniversalLiquidatorBase.ZeroAddress.selector));
        new FlashLiquidator(
            address(0), HOT_OPERATOR, address(vault), address(pool), address(router), address(oracle), MIN_PROFIT_BPS
        );
    }

    /// One key in both roles is the arrangement the split exists to prevent, so the
    /// constructor refuses it even when the deployer asks for it by name.
    function testOwnerCannotBeTheOperator() public {
        vm.expectRevert(abi.encodeWithSelector(UniversalLiquidatorBase.BadRoles.selector));
        new FlashLiquidator(
            COLD_OWNER, COLD_OWNER, address(vault), address(pool), address(router), address(oracle), MIN_PROFIT_BPS
        );
    }

    /// The keeper host's deploy key signs the deployment and receives nothing for
    /// it: no pause, no operator change, no floor change, no rescue, and no
    /// liquidation rights.
    function testDeployKeyHasNoAdminRightsWhenItIsNotTheOwner() public {
        FlashLiquidator fresh = _deployWith(COLD_OWNER, HOT_OPERATOR);

        (bool pauseCall, ) = address(fresh).call(abi.encodeWithSelector(FlashLiquidator.setPaused.selector, true));
        require(!pauseCall, "the deploy key paused a contract it does not own");
        (bool operatorCall, ) =
            address(fresh).call(abi.encodeWithSelector(FlashLiquidator.setOperator.selector, address(this)));
        require(!operatorCall, "the deploy key gave itself the operator role");
        (bool floorCall, ) =
            address(fresh).call(abi.encodeWithSelector(FlashLiquidator.setMinProfitBps.selector, 0));
        require(!floorCall, "the deploy key lowered the floor");
        (bool rescueCall, ) = address(fresh).call(
            abi.encodeWithSelector(FlashLiquidator.rescueToken.selector, address(debt), address(this), 1)
        );
        require(!rescueCall, "the deploy key rescued tokens");
        (bool liquidateCall, ) =
            address(fresh).call(abi.encodeWithSelector(FlashLiquidator.liquidate.selector, params()));
        require(!liquidateCall, "the deploy key liquidated without the operator role");

        require(fresh.owner() == COLD_OWNER, "the owner moved");
        require(fresh.operator() == HOT_OPERATOR, "the operator moved");
        require(!fresh.paused(), "the pause changed");
    }

    function _selector(bytes memory data) internal pure returns (bytes4 sel) {
        if (data.length < 4) return bytes4(0);
        assembly {
            sel := mload(add(data, 32))
        }
    }

    /// The revert payload after the selector, so a test can read the named
    /// error's arguments instead of only its name.
    function _args(bytes memory data) internal pure returns (bytes memory payload) {
        if (data.length <= 4) return hex"";
        payload = new bytes(data.length - 4);
        for (uint256 i = 0; i < payload.length; i++) payload[i] = data[i + 4];
    }

    function params() internal view returns (UniversalLiquidatorBase.Params memory) {
        return paramsAt(block.timestamp + 300);
    }

    function paramsAt(uint256 deadline) internal view returns (UniversalLiquidatorBase.Params memory) {
        return paramsWith(PATH, deadline);
    }

    function paramsWith(bytes memory path, uint256 deadline) internal view returns (UniversalLiquidatorBase.Params memory) {
        return UniversalLiquidatorBase.Params({
            collateralAsset: address(collateral),
            debtAsset: address(debt),
            user: BORROWER,
            debtToCover: DEBT_TO_COVER,
            swapPath: path,
            deadline: deadline
        });
    }

    /// The floor at 500 bps of the 100 debt the Pool repays: 5 debt tokens. It is
    /// a share of debt, not of the seized value, which is what the live v2 does.
    function _floor() internal pure returns (uint256) {
        return (DEBT_TO_COVER * MIN_PROFIT_BPS) / 10_000;
    }

    function _lastLiquidated() internal returns (uint256 covered, uint256 seized, uint256 fee, uint256 profit) {
        Vm.Log[] memory logs = vm.getRecordedLogs();
        for (uint256 i = logs.length; i > 0; i--) {
            Vm.Log memory entry = logs[i - 1];
            if (entry.emitter == address(liquidator) && entry.topics.length > 0 && entry.topics[0] == LIQUIDATED_TOPIC) {
                return abi.decode(entry.data, (uint256, uint256, uint256, uint256));
            }
        }
        revert("no Liquidated event");
    }

    /// The callback must only be callable by the vault.
    function testCallbackRejectsNonVault() public {
        address[] memory tokens = new address[](1);
        tokens[0] = address(debt);
        uint256[] memory amounts = new uint256[](1);
        amounts[0] = DEBT_TO_COVER;
        uint256[] memory fees = new uint256[](1);
        fees[0] = 0;

        (bool ok, bytes memory data) = address(liquidator).call(
            abi.encodeWithSelector(
                FlashLiquidator.receiveFlashLoan.selector,
                tokens,
                amounts,
                fees,
                abi.encode(params())
            )
        );
        require(!ok, "callback accepted a caller that is not the vault");
        // Assert the reason, not merely that something failed: without the guard
        // the call reverts later on a token balance, which would look identical.
        require(
            _selector(data) == UniversalLiquidatorBase.NotProvider.selector,
            "callback rejected the caller for the wrong reason"
        );
    }

    /// The Vault's flashLoan is permissionless. A stranger that requests a loan
    /// *to this contract* must be refused, because `liquidate` never set the hash.
    function testCallbackRejectsThirdPartyFlashLoan() public {
        Actor stranger = new Actor();
        (bool ok, bytes memory data) = address(stranger).call(
            abi.encodeWithSelector(
                Actor.callFlashLoan.selector,
                vault,
                address(liquidator),
                address(debt),
                DEBT_TO_COVER,
                abi.encode(params())
            )
        );
        require(!ok, "a third party drove the flash-loan callback");
        require(_selector(data) == UniversalLiquidatorBase.NotPending.selector, "third party was refused for the wrong reason");
        require(!pool.called(), "a third party reached the Aave pool");
    }

    /// The same attempt while paused is still refused for the binding, not the
    /// pause: the pause must not be what a third party relies on.
    function testCallbackRejectsThirdPartyWhilePaused() public {
        liquidator.setPaused(true);
        Actor stranger = new Actor();
        (bool ok, bytes memory data) = address(stranger).call(
            abi.encodeWithSelector(
                Actor.callFlashLoan.selector,
                vault,
                address(liquidator),
                address(debt),
                DEBT_TO_COVER,
                abi.encode(params())
            )
        );
        require(!ok, "a third party drove the callback while paused");
        require(_selector(data) == UniversalLiquidatorBase.NotPending.selector, "pause masked a missing binding");
        require(!pool.called(), "a third party reached the Aave pool while paused");
    }

    /// The pause is re-checked inside the callback, so flipping it mid-transaction
    /// still stops the liquidation. Without that check this call would settle.
    function testCallbackRechecksPausedMidFlight() public {
        vault.setHook(address(this));
        (bool ok, bytes memory data) = address(liquidator).call(
            abi.encodeWithSelector(FlashLiquidator.liquidate.selector, params())
        );
        vault.setHook(address(0));
        liquidator.setPaused(false);

        require(!ok, "callback settled a liquidation paused mid-flight");
        require(_selector(data) == UniversalLiquidatorBase.Paused.selector, "callback ignored the pause");
        require(!pool.called(), "paused callback reached the Aave pool");
    }

    /// A caller that is neither owner nor operator is refused, for that reason.
    function testLiquidateRejectsStranger() public {
        Actor stranger = new Actor();
        (bool ok, bytes memory data) = address(stranger).call(
            abi.encodeWithSelector(Actor.callLiquidate.selector, liquidator, params())
        );
        require(!ok, "liquidate accepted a caller that is not the owner or operator");
        require(
            _selector(data) == UniversalLiquidatorBase.NotOperator.selector,
            "stranger was refused for the wrong reason"
        );
    }

    /// The separation of duties: the hot operator can liquidate, and the profit
    /// still goes to the cold owner, never to the operator.
    function testOperatorLiquidatesAndProfitGoesToOwner() public {
        Actor keeper = new Actor();
        liquidator.setOperator(address(keeper));
        require(liquidator.operator() == address(keeper), "operator was not set");

        uint256 ownerBefore = debt.balanceOf(address(this));
        keeper.callLiquidate(liquidator, params());

        require(pool.called(), "operator could not liquidate");
        require(debt.balanceOf(address(this)) == ownerBefore + 10e18, "profit did not reach the owner");
        require(debt.balanceOf(address(keeper)) == 0, "operator kept part of the profit");
    }

    /// Revoking the operator removes its right immediately.
    function testOwnerCanRevokeOperator() public {
        Actor keeper = new Actor();
        liquidator.setOperator(address(keeper));
        keeper.callLiquidate(liquidator, params());

        liquidator.setOperator(address(0));
        (bool ok, bytes memory data) = address(keeper).call(
            abi.encodeWithSelector(Actor.callLiquidate.selector, liquidator, params())
        );
        require(!ok, "a revoked operator could still liquidate");
        require(_selector(data) == UniversalLiquidatorBase.NotOperator.selector, "revocation used the wrong guard");
    }

    /// Only the owner can change the operator, the pause or the profit floor.
    function testRoleChangesAreOwnerOnly() public {
        Actor stranger = new Actor();

        (bool okOperator, ) = address(stranger).call(
            abi.encodeWithSelector(Actor.callSetOperator.selector, liquidator, address(stranger))
        );
        require(!okOperator, "a stranger changed the operator");

        (bool okPause, ) = address(stranger).call(
            abi.encodeWithSelector(Actor.callSetPaused.selector, liquidator, true)
        );
        require(!okPause, "a stranger paused the contract");

        (bool okFloor, ) = address(stranger).call(
            abi.encodeWithSelector(Actor.callSetMinProfitBps.selector, liquidator, 0)
        );
        require(!okFloor, "a stranger lowered the profit floor");
        require(liquidator.minProfitBps() == MIN_PROFIT_BPS, "floor changed without the owner");

        (bool okPath, ) = address(stranger).call(
            abi.encodeWithSelector(Actor.callSetPathAllowed.selector, liquidator, hex"02", true)
        );
        require(!okPath, "a stranger allowed a swap path");
        require(!liquidator.allowedPath(keccak256(hex"02")), "a path was allowed without the owner");

        (bool okTarget, ) = address(stranger).call(
            abi.encodeWithSelector(Actor.callSetSwapTarget.selector, liquidator, address(router), false)
        );
        require(!okTarget, "a stranger changed the swap-target allowlist");
        require(liquidator.swapTargetAllowed(address(router)), "the router was revoked without the owner");
    }

    /// The pause blocks the owner and the operator alike.
    function testPauseBlocksEveryCaller() public {
        Actor keeper = new Actor();
        liquidator.setOperator(address(keeper));
        liquidator.setPaused(true);

        (bool ownerBlocked, bytes memory ownerData) = address(liquidator).call(
            abi.encodeWithSelector(FlashLiquidator.liquidate.selector, params())
        );
        require(!ownerBlocked, "paused contract accepted the owner");
        require(_selector(ownerData) == UniversalLiquidatorBase.Paused.selector, "owner was refused for the wrong reason");

        (bool keeperBlocked, bytes memory keeperData) = address(keeper).call(
            abi.encodeWithSelector(Actor.callLiquidate.selector, liquidator, params())
        );
        require(!keeperBlocked, "paused contract accepted the operator");
        require(_selector(keeperData) == UniversalLiquidatorBase.Paused.selector, "operator was refused for the wrong reason");

        liquidator.setPaused(false);
        liquidator.liquidate(params());
        require(pool.called(), "unpause did not restore liquidations");
    }

    /// A healthy borrower is refused at once by the health-factor pre-check,
    /// before the expired deadline and before any flash loan or Pool call. At
    /// 1.00 exactly and above it reverts with BorrowerHealthy; just below 1.00
    /// the liquidation proceeds.
    function testHealthyBorrowerIsRejectedFirst() public {
        pool.setHealthFactor(1e18);
        vm.expectRevert(
            abi.encodeWithSelector(UniversalLiquidatorBase.BorrowerHealthy.selector, BORROWER, 1e18)
        );
        liquidator.liquidate(paramsAt(block.timestamp - 1));
        require(!pool.called(), "a healthy borrower reached the Pool");

        pool.setHealthFactor(12e17);
        vm.expectRevert(
            abi.encodeWithSelector(UniversalLiquidatorBase.BorrowerHealthy.selector, BORROWER, 12e17)
        );
        liquidator.liquidate(params());
        require(!pool.called(), "a borrower above 1.00 reached the Pool");

        pool.setHealthFactor(1e18 - 1);
        liquidator.liquidate(params());
        require(pool.called(), "a borrower below 1.00 was not liquidated");
    }

    /// Dust sent to the contract is recoverable, and only by the owner.
    function testRescueTokenIsOwnerOnly() public {
        debt.mint(address(liquidator), 3e18);
        Actor stranger = new Actor();

        (bool ok, ) = address(stranger).call(
            abi.encodeWithSelector(Actor.callRescue.selector, liquidator, address(debt), address(stranger), 3e18)
        );
        require(!ok, "a stranger rescued funds");
        require(debt.balanceOf(address(liquidator)) == 3e18, "rescue moved funds for a stranger");

        liquidator.rescueToken(address(debt), address(this), 3e18);
        require(debt.balanceOf(address(this)) == 3e18, "owner rescue did not move the dust");
        require(debt.balanceOf(address(liquidator)) == 0, "dust remained after rescue");
    }

    /// If the swap cannot cover loan + floor, the whole transaction must revert
    /// and leave no trace: no collateral moved, no debt repaid.
    function testMinOutRevertRollsBackEverything() public {
        router.setRate(1, 2); // 110 collateral becomes 55 debt, less than the 100 owed

        (bool ok, ) = address(liquidator).call(
            abi.encodeWithSelector(FlashLiquidator.liquidate.selector, params())
        );
        require(!ok, "expected a revert when the swap cannot repay the loan");

        require(!pool.called(), "pool state survived a reverted liquidation");
        require(debt.balanceOf(address(pool)) == 0, "debt moved despite the revert");
        require(debt.balanceOf(address(this)) == 0, "owner was paid from a reverted call");
        require(debt.balanceOf(address(liquidator)) == 0, "liquidator kept funds after a revert");
    }

    /// A profitable liquidation repays the vault exactly and routes the rest to the owner.
    function testProfitRoutedToOwnerAndLoanRepaid() public {
        uint256 vaultBefore = debt.balanceOf(address(vault));

        liquidator.liquidate(params());

        require(pool.called(), "pool was not called");
        require(liquidator.operator() == HOT_OPERATOR, "operator was not the constructor argument");
        require(!liquidator.paused(), "contract deployed paused");
        require(pool.lastUser() == BORROWER, "wrong borrower liquidated");
        require(pool.lastDebtToCover() == DEBT_TO_COVER, "wrong amount repaid");

        require(debt.balanceOf(address(vault)) == vaultBefore, "vault was not repaid in full");
        require(debt.balanceOf(address(this)) == 10e18, "profit was not routed to the owner");
        require(debt.balanceOf(address(liquidator)) == 0, "liquidator retained funds");
        require(collateral.balanceOf(address(liquidator)) == 0, "liquidator retained collateral");
    }

    /// A non-zero flash fee comes out of the proceeds, never out of the vault.
    function testFeeIsRepaidOutOfProceeds() public {
        vault.setFee(1e18);
        uint256 vaultBefore = debt.balanceOf(address(vault));

        liquidator.liquidate(params());

        require(debt.balanceOf(address(vault)) == vaultBefore + 1e18, "flash fee was not repaid");
        require(debt.balanceOf(address(this)) == 9e18, "profit after the fee is wrong");
    }

    /// The floor is owner-set state measured on the debt the Pool repaid, so a
    /// route that pays the loan but skims the bonus is refused. Zeroing the floor —
    /// which only the owner can do — lets the same route through, proving where the
    /// guard lives.
    function testAdversarialRouteCannotSkimTheBonus() public {
        router.setRate(95, 100); // 104.5 back: repays 100, misses the 5 floor

        (bool ok, bytes memory data) = address(liquidator).call(
            abi.encodeWithSelector(FlashLiquidator.liquidate.selector, params())
        );
        require(!ok, "a route skimming the bonus cleared the floor");
        // The floor reaches the swap as amountOutMinimum, so the router rejects the
        // thin output before the post-swap balance check can. That selector is
        // Error(string) from SwapRouter02's "Too little received".
        require(_selector(data) == 0x08c379a0, "bonus skim was not blocked by the swap's minimum output");

        liquidator.setMinProfitBps(0);
        uint256 ownerBefore = debt.balanceOf(address(this));
        liquidator.liquidate(params());
        require(debt.balanceOf(address(this)) == ownerBefore + 4.5e18, "floorless route did not settle");
    }

    /// The operator may name a path, but it must be one the owner allowed. This is
    /// the guard that replaced "the operator chooses where the collateral goes".
    function testUnallowedPathIsRefused() public {
        bytes memory other = hex"01";

        (bool ok, bytes memory data) = address(liquidator).call(
            abi.encodeWithSelector(FlashLiquidator.liquidate.selector, paramsWith(other, block.timestamp + 300))
        );
        require(!ok, "an unallowed swap path was executed");
        require(
            _selector(data) == UniversalLiquidatorBase.PathNotAllowed.selector,
            "unallowed path was refused for the wrong reason"
        );
        require(!pool.called(), "an unallowed path reached the Aave pool");
    }

    /// Revoking a path stops it immediately, with no redeploy and no other change.
    function testRevokedPathIsRefused() public {
        liquidator.setPathAllowed(PATH, false);

        (bool ok, bytes memory data) = address(liquidator).call(
            abi.encodeWithSelector(FlashLiquidator.liquidate.selector, params())
        );
        require(!ok, "a revoked swap path was still executed");
        require(_selector(data) == UniversalLiquidatorBase.PathNotAllowed.selector, "revocation used the wrong guard");
    }

    /// The router is on the swap-target allowlist because the constructor seeds it.
    /// Revoking it must stop every swap, and only the owner can revoke it.
    function testSwapTargetNotAllowedIsRefused() public {
        liquidator.setSwapTarget(address(router), false);

        (bool ok, bytes memory data) = address(liquidator).call(
            abi.encodeWithSelector(FlashLiquidator.liquidate.selector, params())
        );
        require(!ok, "a revoked swap target was still called");
        require(
            _selector(data) == UniversalLiquidatorBase.SwapTargetNotAllowed.selector,
            "revoked target was refused for the wrong reason"
        );

        liquidator.setSwapTarget(address(router), true);
        liquidator.liquidate(params());
        require(pool.called(), "re-allowing the router did not restore the swap");
    }

    /// A liquidation that hands over nothing has nothing to sell. It must fail by
    /// name rather than divide a zero floor and borrow for nothing.
    function testNothingSeizedIsRefused() public {
        pool.setSeized(0);

        (bool ok, bytes memory data) = address(liquidator).call(
            abi.encodeWithSelector(FlashLiquidator.liquidate.selector, params())
        );
        require(!ok, "a liquidation that seized nothing was accepted");
        require(_selector(data) == UniversalLiquidatorBase.NothingSeized.selector, "wrong refusal for an empty seizure");
        require(debt.balanceOf(address(router)) > 0, "the swap should not have run");
    }

    /// The Vault's reported amount is part of the request check: a loan this
    /// contract did not ask for cannot be settled through its callback.
    function testVaultAmountMismatchIsRefused() public {
        vault.setMangleAmount(true);

        (bool ok, bytes memory data) = address(liquidator).call(
            abi.encodeWithSelector(FlashLiquidator.liquidate.selector, params())
        );
        require(!ok, "a mismatched Vault amount was accepted");
        require(_selector(data) == UniversalLiquidatorBase.BadRoute.selector, "wrong refusal for a mismatched amount");
    }

    /// The fee array is checked with the amount: without the length guard the
    /// callback would read `feeAmounts[0]` on an empty array and revert with a
    /// panic instead of a named refusal.
    function testVaultWithNoFeeArrayIsRefused() public {
        vault.setDropFees(true);

        (bool ok, bytes memory data) = address(liquidator).call(
            abi.encodeWithSelector(FlashLiquidator.liquidate.selector, params())
        );
        require(!ok, "a Vault with no fee array was accepted");
        require(_selector(data) == UniversalLiquidatorBase.BadRoute.selector, "wrong refusal for an empty fee array");
    }

    /// The contract approves the router for exactly the seized amount and then
    /// zeroes it, so no allowance outlives the swap. SwapRouter02 consumes the
    /// whole approval on a normal route, which is why this assertion has to be
    /// paired with the under-pull case below to mean anything.
    function testRouterAllowanceIsZeroAfterTheSwap() public {
        liquidator.liquidate(params());

        require(
            collateral.allowance(address(liquidator), address(router)) == 0,
            "a collateral allowance to the router survived the swap"
        );
        require(
            debt.allowance(address(liquidator), address(pool)) == 0,
            "a debt allowance to the pool survived the liquidation"
        );
    }

    /// The under-pull route is the case the zeroing exists for: the router takes
    /// half of what it was approved for, so the approval itself has to be revoked
    /// rather than left to the token's own accounting.
    function testRouterAllowanceIsZeroWhenTheRouteUnderPulls() public {
        router.setPull(1, 2); // pulls 55 of the 110 approved
        router.setRate(3, 1); // and pays 165, which clears the 105.5 required

        liquidator.liquidate(params());

        require(
            collateral.allowance(address(liquidator), address(router)) == 0,
            "an unspent router allowance survived an under-pulling route"
        );
        require(
            collateral.balanceOf(address(router)) == 55e18,
            "the route did not pull the reduced amount"
        );
        // The half the route did not take stays with the contract as dust. It is
        // owner-recoverable with rescueToken; the point here is that the approval
        // over it is gone.
        require(
            collateral.balanceOf(address(liquidator)) == 55e18,
            "unswapped collateral was not left behind for the owner to rescue"
        );
    }

    /// A reverted swap leaves no approval either: the whole call unwinds.
    function testRouterAllowanceIsZeroAfterARevertedSwap() public {
        router.setRate(1, 2); // 110 collateral becomes 55 debt, less than the 100 owed

        (bool ok, ) = address(liquidator).call(
            abi.encodeWithSelector(FlashLiquidator.liquidate.selector, params())
        );
        require(!ok, "expected a revert when the swap cannot repay the loan");

        require(
            collateral.allowance(address(liquidator), address(router)) == 0,
            "a router allowance survived a reverted swap"
        );
        require(
            debt.allowance(address(liquidator), address(pool)) == 0,
            "a pool allowance survived a reverted swap"
        );
    }

    /// Aave pulls `debtToCover` from the caller, so the Pool must be approved for
    /// exactly that amount before the call, and the approval must be gone when it
    /// returns. Requirement AAV-02 in docs/LIQUIDATION.md.
    function testPoolPullsExactlyTheDebtCoveredAndKeepsNoAllowance() public {
        liquidator.liquidate(params());

        require(pool.allowanceSeen() == DEBT_TO_COVER, "the Pool was not approved for the debt it pulled");
        require(debt.balanceOf(address(pool)) == DEBT_TO_COVER, "the Pool did not pull the debt");
        require(debt.allowance(address(liquidator), address(pool)) == 0, "the Pool allowance outlived the call");
    }

    /// `receiveAToken` is false: the liquidator takes the underlying collateral,
    /// which is the only form the packed swap path can sell. Requirement AAV-06.
    function testLiquidationAsksForTheUnderlyingNotTheAToken() public {
        liquidator.liquidate(params());

        require(!pool.lastReceiveAToken(), "the liquidation asked for aTokens");
        require(collateral.balanceOf(address(router)) == SEIZED, "the underlying collateral did not reach the swap");
    }

    /// Aave caps the repayable debt instead of reverting. The contract must report
    /// what was actually covered and still settle the loan it borrowed.
    function testAaveCappedCoverReportsCoveredAmount() public {
        pool.setCap(60e18); // close factor allows only 60 of the 100 requested

        vm.recordLogs();
        liquidator.liquidate(params());
        (uint256 covered, uint256 seized, , uint256 profit) = _lastLiquidated();

        require(covered == 60e18, "event did not report the capped amount");
        require(seized == SEIZED, "event did not report the seized collateral");
        require(pool.lastDebtToCover() == 60e18, "pool was not capped");
        // The Vault lent 100, Aave took 60, the swap returned 110: profit is the
        // 40 that stayed plus the 10 the swap earned.
        require(profit == 50e18, "capped liquidation profit is wrong");
        require(debt.balanceOf(address(this)) == 50e18, "capped profit did not reach the owner");
        // The 40 the Pool did not pull must not stay approved afterwards.
        require(debt.allowance(address(liquidator), address(pool)) == 0, "residual pool allowance");
    }

    /// Aave caps a cover at the close factor, so the flash loan borrowed more
    /// than the Pool pulled. The part it did not pull is still in the contract and
    /// is part of the repayment, so the swap's minimum asks only for the rest.
    /// The trade settles: principal plus fee goes back to the Vault and the floor
    /// to the owner. Requirement AAV-07.
    function testCloseFactorCapRepaysPrincipalAndFeeFromTheUnspentLoan() public {
        pool.setCap(60e18); // the close factor allows 60 of the 100 requested
        // 110 seized at 58% is 63.8: enough to cover the 63 the swap owes once the
        // 40 unspent loan is counted, and not enough for the old 103 minimum.
        router.setRate(58, 100);

        uint256 vaultBefore = debt.balanceOf(address(vault));
        uint256 ownerBefore = debt.balanceOf(address(this));
        vm.recordLogs();
        liquidator.liquidate(params());

        (uint256 covered, , , uint256 profit) = _lastLiquidated();
        require(covered == 60e18, "the cap was not applied");
        require(pool.called(), "the pool was never called");
        // The Vault lent 100 and got 100 back, so its balance is where it started:
        // the cap did not leave any of the principal owed.
        require(debt.balanceOf(address(vault)) == vaultBefore, "the Vault was left short");
        // 40 unspent + 63.8 swapped - 100 owed = 3.8, which is above the 3 floor.
        require(profit == 3.8e18, "the capped profit is wrong");
        require(debt.balanceOf(address(this)) == ownerBefore + 3.8e18, "the profit did not reach the owner");
        require(debt.balanceOf(address(liquidator)) == 0, "the contract kept debt after settling");
    }

    /// The capped case with a route that cannot cover principal plus fee even with
    /// the unspent loan: a named, decodable refusal, not a bare token revert. The
    /// router here returns less than the minimum it was handed, which is the only
    /// way the guard is reachable with a minimum set from the same numbers.
    function testCappedPositionWhoseSwapCannotCoverPrincipalAndFeeRevertsWithTheNamedReason() public {
        pool.setCap(60e18);
        router.setSkipsMinimum(true);
        router.setRate(50, 100); // 110 seized becomes 55

        uint256 vaultBefore = debt.balanceOf(address(vault));
        (bool ok, bytes memory data) = address(liquidator).call(
            abi.encodeWithSelector(FlashLiquidator.liquidate.selector, params())
        );
        require(!ok, "a short capped repay settled anyway");
        require(
            _selector(data) == UniversalLiquidatorBase.RepayShortfall.selector,
            "the shortfall did not carry its own name"
        );
        (uint256 available, uint256 required) = abi.decode(_args(data), (uint256, uint256));
        // 40 unspent + 55 swapped = 95 against the 100 owed.
        require(available == 95e18, "wrong available amount");
        require(required == 100e18, "wrong required amount");
        require(debt.balanceOf(address(vault)) == vaultBefore, "the Vault was paid from a reverted call");
    }

    /// The floor and the swap are both priced off the collateral this liquidation
    /// seized, measured as a delta. Dust sent to the contract therefore cannot
    /// raise the bar and cannot be pulled into the swap: when the whole balance was
    /// swapped, one cheap transfer of a collateral token was enough to make every
    /// later liquidation revert on `amountOutMinimum`, at no cost to the sender.
    function testCollateralDustCannotGriefTheSwap() public {
        collateral.mint(address(liquidator), 1000e18);
        router.setRate(1, 1); // 110 seized -> 110 back, above the 105.5 required

        vm.recordLogs();
        liquidator.liquidate(params());
        (uint256 covered, uint256 seized, , uint256 profit) = _lastLiquidated();

        require(covered == DEBT_TO_COVER, "wrong covered amount");
        require(seized == SEIZED, "dust was counted as seized collateral");
        // A balance-based swap would have sold 1110 and a balance-based floor would
        // have demanded 5% of 1110 = 55.5, so this route would have reverted.
        require(profit == 10e18, "profit is not the seized delta's bonus");
        require(collateral.balanceOf(address(liquidator)) == 1000e18, "dust was swapped into the trade");

        liquidator.rescueToken(address(collateral), address(this), 1000e18);
        require(collateral.balanceOf(address(this)) == 1000e18, "owner could not rescue the dust");
    }

    /// A payload that sat in a mempool must expire, not execute against a pool
    /// that has moved. Checked at the front door, before the loan is requested.
    function testExpiredDeadlineIsRefused() public {
        uint256 deadline = vm.getBlockTimestamp() + 300;
        vm.warp(deadline + 1);

        (bool ok, bytes memory data) = address(liquidator).call(
            abi.encodeWithSelector(FlashLiquidator.liquidate.selector, paramsAt(deadline))
        );
        require(!ok, "an expired payload was executed");
        require(
            _selector(data) == UniversalLiquidatorBase.DeadlineExpired.selector,
            "expired payload refused for the wrong reason"
        );
    }

    /// The deadline is only a bound if the router enforces it too: SwapRouter02 has
    /// no deadline in ExactInputParams, so the swap has to go through multicall.
    function testDeadlineReachesTheRouter() public {
        uint256 deadline = block.timestamp + 300;

        liquidator.liquidate(paramsAt(deadline));

        require(router.multicalls() == 1, "the swap did not go through multicall");
        require(router.lastDeadline() == deadline, "the router received a different deadline");
    }

}
