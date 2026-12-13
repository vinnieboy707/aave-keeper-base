// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import { FlashLiquidator } from "../FlashLiquidator.sol";

// No forge-std: these tests use plain require() and low-level calls, so the
// suite has no dependency that could silently change between runs.

interface IERC20 {
    function balanceOf(address) external view returns (uint256);
    function approve(address, uint256) external returns (bool);
    function transfer(address, uint256) external returns (bool);
    function transferFrom(address, address, uint256) external returns (bool);
}

contract MockToken is IERC20 {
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

interface IFlashLoanRecipient {
    function receiveFlashLoan(
        address[] calldata tokens,
        uint256[] calldata amounts,
        uint256[] calldata feeAmounts,
        bytes calldata userData
    ) external;
}

/// Mirrors the Balancer Vault: lends, invokes the callback, then demands repayment.
contract MockVault {
    uint256 public feePerLoan;

    function setFee(uint256 fee) external {
        feePerLoan = fee;
    }

    function flashLoan(
        address recipient,
        address[] calldata tokens,
        uint256[] calldata amounts,
        bytes calldata userData
    ) external {
        require(tokens.length == 1, "SINGLE_TOKEN_ONLY");
        uint256 before = IERC20(tokens[0]).balanceOf(address(this));

        uint256[] memory fees = new uint256[](1);
        fees[0] = feePerLoan;

        IERC20(tokens[0]).transfer(recipient, amounts[0]);
        IFlashLoanRecipient(recipient).receiveFlashLoan(tokens, amounts, fees, userData);

        require(IERC20(tokens[0]).balanceOf(address(this)) >= before, "LOAN_NOT_REPAID");
    }
}

/// Mirrors the Aave Pool: takes the repaid debt and hands over collateral.
contract MockPool {
    address public immutable collateral;
    address public immutable debt;
    uint256 public seized;
    bool public called;
    address public lastUser;
    uint256 public lastDebtToCover;

    constructor(address collateral_, address debt_) {
        collateral = collateral_;
        debt = debt_;
    }

    function setSeized(uint256 amount) external {
        seized = amount;
    }

    function liquidationCall(
        address collateralAsset,
        address debtAsset,
        address user,
        uint256 debtToCover,
        bool
    ) external {
        require(collateralAsset == collateral && debtAsset == debt, "WRONG_ASSETS");
        IERC20(debt).transferFrom(msg.sender, address(this), debtToCover);
        IERC20(collateral).transfer(msg.sender, seized);

        called = true;
        lastUser = user;
        lastDebtToCover = debtToCover;
    }
}

/// Mirrors SwapRouter02::exactInput, including the amountOutMinimum check.
contract MockRouter {
    address public immutable collateral;
    address public immutable debt;
    uint256 public rateNum = 1;
    uint256 public rateDen = 1;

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

    function exactInput(ExactInputParams calldata p) external returns (uint256) {
        IERC20(collateral).transferFrom(msg.sender, address(this), p.amountIn);
        uint256 out = (p.amountIn * rateNum) / rateDen;
        require(out >= p.amountOutMinimum, "Too little received");
        IERC20(debt).transfer(p.recipient, out);
        return out;
    }
}

/// Stands in for a stranger, a compromised operator, or a revoked keeper: any
/// caller that is not the owner and not the current operator.
contract Actor {
    function callLiquidate(FlashLiquidator target, FlashLiquidator.Params calldata p) external {
        target.liquidate(p);
    }

    function callSetOperator(FlashLiquidator target, address who) external {
        target.setOperator(who);
    }

    function callSetPaused(FlashLiquidator target, bool value) external {
        target.setPaused(value);
    }

    function callRescue(FlashLiquidator target, address token, address to, uint256 amount) external {
        target.rescueToken(token, to, amount);
    }
}

contract FlashLiquidatorTest {
    MockToken internal debt;
    MockToken internal collateral;
    MockVault internal vault;
    MockPool internal pool;
    MockRouter internal router;
    FlashLiquidator internal liquidator;

    uint256 internal constant DEBT_TO_COVER = 100e18;
    uint256 internal constant SEIZED = 110e18;
    address internal constant BORROWER = address(0xBEEF);

    constructor() {
        debt = new MockToken();
        collateral = new MockToken();
        vault = new MockVault();
        pool = new MockPool(address(collateral), address(debt));
        router = new MockRouter(address(collateral), address(debt));
        liquidator = new FlashLiquidator(address(vault), address(pool), address(router), address(this));

        debt.mint(address(vault), 1000e18);
        debt.mint(address(router), 1000e18);
        collateral.mint(address(pool), 1000e18);
        pool.setSeized(SEIZED);
    }

    function _selector(bytes memory data) internal pure returns (bytes4 sel) {
        if (data.length < 4) return bytes4(0);
        assembly {
            sel := mload(add(data, 32))
        }
    }

    function params(uint256 minProfit) internal view returns (FlashLiquidator.Params memory) {
        return FlashLiquidator.Params({
            collateralAsset: address(collateral),
            debtAsset: address(debt),
            user: BORROWER,
            debtToCover: DEBT_TO_COVER,
            minProfit: minProfit,
            swapPath: hex"00"
        });
    }

    /// The owner comes from the constructor, not from the deployer.
    ///
    /// The deployer here is this test contract and the owner is another
    /// address: the deployer pays gas, owns nothing, and cannot pause, rotate
    /// the operator or rescue.
    function testOwnerIsTheConstructorArgumentNotTheDeployer() public {
        address coldOwner = address(0xCAFE);
        FlashLiquidator fresh = new FlashLiquidator(
            address(vault),
            address(pool),
            address(router),
            coldOwner
        );

        require(fresh.owner() == coldOwner, "owner is not the constructor argument");
        require(fresh.operator() == coldOwner, "operator was not seeded with the owner");
        require(fresh.owner() != address(this), "the deployer became the owner");

        (bool deployerPaused, bytes memory pauseData) = address(fresh).call(
            abi.encodeWithSelector(FlashLiquidator.setPaused.selector, true)
        );
        require(!deployerPaused, "the deployer could pause a contract it does not own");
        require(
            _selector(pauseData) == FlashLiquidator.NotOwner.selector,
            "the deployer was refused for the wrong reason"
        );

        (bool deployerOperated, ) = address(fresh).call(
            abi.encodeWithSelector(FlashLiquidator.setOperator.selector, address(this))
        );
        require(!deployerOperated, "the deployer could take the operator role");
    }

    /// A zero owner is refused at construction: nobody could ever pause or
    /// rotate, so the contract would be unownable from its first block.
    function testZeroOwnerIsRefused() public {
        bytes memory code = abi.encodePacked(
            type(FlashLiquidator).creationCode,
            abi.encode(address(vault), address(pool), address(router), address(0))
        );
        (bool ok, ) = address(this).call(code);
        require(!ok, "a zero owner was accepted");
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
                abi.encode(params(0))
            )
        );
        require(!ok, "callback accepted a caller that is not the vault");
        // Assert the reason, not merely that something failed: without the guard
        // the call reverts later on a token balance, which would look identical.
        require(
            _selector(data) == FlashLiquidator.NotVault.selector,
            "callback rejected the caller for the wrong reason"
        );
    }

    /// A caller that is neither owner nor operator is refused, for that reason.
    function testLiquidateRejectsStranger() public {
        Actor stranger = new Actor();
        (bool ok, bytes memory data) = address(stranger).call(
            abi.encodeWithSelector(Actor.callLiquidate.selector, liquidator, params(0))
        );
        require(!ok, "liquidate accepted a caller that is not the owner or operator");
        require(
            _selector(data) == FlashLiquidator.NotOperator.selector,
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
        keeper.callLiquidate(liquidator, params(5e18));

        require(pool.called(), "operator could not liquidate");
        require(debt.balanceOf(address(this)) == ownerBefore + 10e18, "profit did not reach the owner");
        require(debt.balanceOf(address(keeper)) == 0, "operator kept part of the profit");
    }

    /// Revoking the operator removes its right immediately.
    function testOwnerCanRevokeOperator() public {
        Actor keeper = new Actor();
        liquidator.setOperator(address(keeper));
        keeper.callLiquidate(liquidator, params(0));

        liquidator.setOperator(address(0));
        (bool ok, bytes memory data) = address(keeper).call(
            abi.encodeWithSelector(Actor.callLiquidate.selector, liquidator, params(0))
        );
        require(!ok, "a revoked operator could still liquidate");
        require(_selector(data) == FlashLiquidator.NotOperator.selector, "revocation used the wrong guard");
    }

    /// Only the owner can change the operator or the pause.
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
    }

    /// The pause blocks the owner and the operator alike.
    function testPauseBlocksEveryCaller() public {
        Actor keeper = new Actor();
        liquidator.setOperator(address(keeper));
        liquidator.setPaused(true);

        (bool ownerBlocked, bytes memory ownerData) = address(liquidator).call(
            abi.encodeWithSelector(FlashLiquidator.liquidate.selector, params(0))
        );
        require(!ownerBlocked, "paused contract accepted the owner");
        require(_selector(ownerData) == FlashLiquidator.Paused.selector, "owner was refused for the wrong reason");

        (bool keeperBlocked, bytes memory keeperData) = address(keeper).call(
            abi.encodeWithSelector(Actor.callLiquidate.selector, liquidator, params(0))
        );
        require(!keeperBlocked, "paused contract accepted the operator");
        require(_selector(keeperData) == FlashLiquidator.Paused.selector, "operator was refused for the wrong reason");

        liquidator.setPaused(false);
        liquidator.liquidate(params(0));
        require(pool.called(), "unpause did not restore liquidations");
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

    /// If the swap cannot cover loan + profit, the whole transaction must revert
    /// and leave no trace: no collateral moved, no debt repaid.
    function testMinOutRevertRollsBackEverything() public {
        router.setRate(1, 2); // 110 collateral becomes 55 debt, less than the 100 owed

        (bool ok, ) = address(liquidator).call(
            abi.encodeWithSelector(FlashLiquidator.liquidate.selector, params(0))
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

        liquidator.liquidate(params(5e18));

        require(pool.called(), "pool was not called");
        require(liquidator.operator() == address(this), "constructor did not seed the operator");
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

        liquidator.liquidate(params(0));

        require(debt.balanceOf(address(vault)) == vaultBefore + 1e18, "flash fee was not repaid");
        require(debt.balanceOf(address(this)) == 9e18, "profit after the fee is wrong");
    }

    /// The profit floor is enforced: a swap that repays the loan but misses
    /// minProfit must revert, while the same swap with a lower floor succeeds.
    function testMinProfitBlocksThinMarginSwap() public {
        router.setRate(104, 100); // 110 collateral -> 114.4 debt: repays 100, 14.4 spare

        (bool ok, bytes memory data) = address(liquidator).call(
            abi.encodeWithSelector(FlashLiquidator.liquidate.selector, params(20e18))
        );
        require(!ok, "swap cleared a 20 token profit floor with only 14.4 spare");
        // The floor must reach the swap as amountOutMinimum. If it were dropped,
        // the swap would succeed and the later balance check would revert with a
        // different error, so the selector distinguishes the two paths.
        require(
            _selector(data) != FlashLiquidator.NotProfitable.selector,
            "profit floor was not enforced by the swap's amountOutMinimum"
        );
        require(_selector(data) == 0x08c379a0, "expected the router's minOut revert");

        uint256 ownerBefore = debt.balanceOf(address(this));
        liquidator.liquidate(params(10e18));
        require(debt.balanceOf(address(this)) == ownerBefore + 144e17, "surplus above the floor was not routed");
    }
}
