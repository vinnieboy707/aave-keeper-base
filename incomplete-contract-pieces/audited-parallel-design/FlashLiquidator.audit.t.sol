// SPDX-License-Identifier: MIT
// PURPOSE: Solidity source Flash Liquidator.audit.t for aave-keeper-base.
// ---------------------------------------------------------------------------
// NOT THE CANONICAL CONTRACT — this suite pins the quarantined file next to it.
// Reference only: it is not compiled and not run, because foundry's test path is
// `contracts/test` and this directory is outside it.
//
// What it is: the adversarial suite written for the audited design beside it —
// a permissionless Balancer Vault, a lender that caps instead of reverting, a
// router that pulls the path's first token, and tampering/self-vault doubles.
// Its seven original exploit tests were inverted into refusals as the fixes
// landed; the `testFIX*` tests were written with those fixes.
//
// What it does not do: it cannot test the canonical contract. The APIs differ
// (`minProfitBps`, `setMinProfitBps`, a params struct with no `minProfit`), so
// running it against `contracts/FlashLiquidator.sol` would not compile.
//
// Why it is not canonical: a test double is only meaningful for the contract it
// doubles. `contracts/test/FlashLiquidator.t.sol` is the suite for the canonical
// contract.
// ---------------------------------------------------------------------------pragma solidity ^0.8.24;

import { FlashLiquidator } from "./FlashLiquidator.sol";

// ---------------------------------------------------------------------------
// Adversarial suite.
//
// Every test here was first written to *break* the contract: the pre-fix version
// of each one asserted that the attack succeeded, and its failure after the fix
// is the proof that the fix works. The tests that still expect a refusal carry
// the `AUDIT-` prefix and name the finding; the `FIX-` tests pin the new guards
// directly.
//
// Protocol behaviour that matters to the findings is modelled explicitly:
//
//   * AuditVault  — permissionless `flashLoan`, exactly like the Balancer V2
//                   Vault: anyone may name any recipient and any userData, and
//                   the Vault only checks that it is repaid.
//   * SelfVault   — a Vault that is also the owner, so a tampered callback can be
//                   attempted *inside* a live initiation and a second callback
//                   can be attempted in the same transaction.
//   * AuditPool   — pulls `min(debtToCover, cap)` like Aave's close-factor cap
//                   (it caps, it does not revert) and delivers collateral.
//   * AuditRouter — SwapRouter02 `exactInput` semantics: pulls the first token of
//                   the path from msg.sender and enforces amountOutMinimum.
// ---------------------------------------------------------------------------

interface IERC20Audit {
    function balanceOf(address account) external view returns (uint256);
    function allowance(address owner, address spender) external view returns (uint256);
    function approve(address spender, uint256 amount) external returns (bool);
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
}

contract AuditToken is IERC20Audit {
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
        require(balanceOf[msg.sender] >= amount, "NO_BALANCE");
        balanceOf[msg.sender] -= amount;
        balanceOf[to] += amount;
        return true;
    }

    function transferFrom(address from, address to, uint256 amount) external returns (bool) {
        require(balanceOf[from] >= amount, "NO_BALANCE");
        require(allowance[from][msg.sender] >= amount, "NO_ALLOWANCE");
        allowance[from][msg.sender] -= amount;
        balanceOf[from] -= amount;
        balanceOf[to] += amount;
        return true;
    }
}

/// Aave's price source. The test sets the numbers, so the swap floor is a value
/// the proofs control rather than an assumption about a live feed.
contract AuditOracle {
    mapping(address => uint256) public price;

    function setPrice(address asset, uint256 value) external {
        price[asset] = value;
    }

    function getAssetPrice(address asset) external view returns (uint256) {
        return price[asset];
    }
}

interface IRecipient {
    function receiveFlashLoan(
        address[] calldata tokens,
        uint256[] calldata amounts,
        uint256[] calldata feeAmounts,
        bytes calldata userData
    ) external;
}

/// The real Vault has no allowlist and no caller check on flashLoan: any address
/// may open a loan for any recipient with any userData. Modelled exactly.
contract AuditVault {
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
        uint256 before = IERC20Audit(tokens[0]).balanceOf(address(this));

        uint256[] memory fees = new uint256[](1);
        fees[0] = feePerLoan;

        IERC20Audit(tokens[0]).transfer(recipient, amounts[0]);
        IRecipient(recipient).receiveFlashLoan(tokens, amounts, fees, userData);

        require(IERC20Audit(tokens[0]).balanceOf(address(this)) >= before + fees[0], "LOAN_NOT_REPAID");
    }
}

/// Aave V3 caps the covered debt at what the close factor allows instead of
/// reverting, which is why `cap` exists here.
contract AuditPool {
    address public immutable collateral;
    address public immutable debt;
    uint256 public seized;
    uint256 public cap = type(uint256).max;
    bool public called;
    uint256 public pulled;

    constructor(address collateral_, address debt_) {
        collateral = collateral_;
        debt = debt_;
    }

    function setSeized(uint256 amount) external {
        seized = amount;
    }

    function setCap(uint256 amount) external {
        cap = amount;
    }

    function liquidationCall(address collateralAsset, address debtAsset, address, uint256 debtToCover, bool) external {
        require(collateralAsset == collateral && debtAsset == debt, "WRONG_ASSETS");
        uint256 amount = debtToCover > cap ? cap : debtToCover;
        IERC20Audit(debt).transferFrom(msg.sender, address(this), amount);
        IERC20Audit(collateral).transfer(msg.sender, seized);
        called = true;
        pulled = amount;
    }
}

/// SwapRouter02 `exactInput`: pulls the path's first token from msg.sender.
/// `rateNum / rateDen` models the price the keeper's collateral fetches in the
/// pool the path names — including a pool the attacker owns.
contract AuditRouter {
    uint256 public rateNum = 1;
    uint256 public rateDen = 1;
    uint256 public lastAmountIn;
    address public lastTokenIn;
    uint256 public calls;
    uint256 public lastDeadline;
    uint256 public multicalls;

    function setRate(uint256 num, uint256 den) external {
        rateNum = num;
        rateDen = den;
    }

    /// SwapRouter02 deadline semantics: the swap only happens through here.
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

    struct ExactInputParams {
        bytes path;
        address recipient;
        uint256 amountIn;
        uint256 amountOutMinimum;
    }

    function exactInput(ExactInputParams calldata p) external returns (uint256) {
        bytes calldata path = p.path;
        address tokenIn;
        assembly {
            tokenIn := shr(96, calldataload(path.offset))
        }

        IERC20Audit(tokenIn).transferFrom(msg.sender, address(this), p.amountIn);
        lastAmountIn = p.amountIn;
        lastTokenIn = tokenIn;
        calls += 1;

        uint256 out = (p.amountIn * rateNum) / rateDen;
        require(out >= p.amountOutMinimum, "Too little received");
        address tokenOut;
        assembly {
            tokenOut := shr(96, calldataload(add(path.offset, sub(path.length, 20))))
        }
        IERC20Audit(tokenOut).transfer(p.recipient, out);
        return out;
    }
}

/// The attacker never calls `liquidate`. It calls the Vault, which calls the
/// contract — the shape that `liquidate`'s access control does not cover.
contract AuditAttacker {
    function openLoan(address vault, address recipient, address[] calldata tokens, uint256[] calldata amounts, bytes calldata userData)
        external
    {
        AuditVault(vault).flashLoan(recipient, tokens, amounts, userData);
    }
}

/// A Vault that is also the owner of the contract, so it can present a tampered
/// or repeated callback while an initiation is live, and can pause the contract
/// in the middle of the loan.
contract SelfVault {
    enum Tamper {
        None,
        Amount,
        Asset,
        Hash,
        Shape,
        Repeat
    }

    FlashLiquidator public immutable target;
    AuditToken public immutable debt;
    AuditToken public immutable collateral;

    Tamper public tamper;
    bool public pauseInLoan;
    bytes4 public lastError;
    uint256 public callbacks;

    constructor(AuditPool pool, AuditRouter router, AuditToken debt_, AuditToken collateral_, AuditOracle oracle_)
    {
        debt = debt_;
        collateral = collateral_;
        target = new FlashLiquidator(address(this), address(pool), address(router), address(oracle_), 100);
    }

    function setTamper(Tamper value) external {
        tamper = value;
    }

    function setPauseInLoan(bool value) external {
        pauseInLoan = value;
    }

    function liquidate(FlashLiquidator.Params calldata p) external {
        target.liquidate(p);
    }

    function setPaused(bool value) external {
        target.setPaused(value);
    }

    /// Balancer semantics: lend, invoke the callback, require repayment.
    ///
    /// The tampered branches call the callback *without* funding it. Every tamper
    /// trips a check that runs before the callback can spend anything, and a real
    /// Vault reverts the whole loan when its callback reverts — this harness
    /// catches instead, so that the refusal itself is what the test observes.
    function flashLoan(
        address recipient,
        address[] calldata tokens,
        uint256[] calldata amounts,
        bytes calldata userData
    ) external {
        require(recipient == address(target), "NOT_TARGET");
        uint256 before = debt.balanceOf(address(this));

        uint256[] memory fees = new uint256[](1);

        Tamper mode = tamper;
        if (mode == Tamper.None && !pauseInLoan) {
            debt.transfer(recipient, amounts[0]);
            IRecipient(recipient).receiveFlashLoan(tokens, amounts, fees, userData);
            require(debt.balanceOf(address(this)) >= before, "LOAN_NOT_REPAID");
        } else {
            address[] memory tTokens = tokens;
            uint256[] memory tAmounts = amounts;
            bytes memory tData = userData;
            if (mode == Tamper.Amount) tAmounts[0] = amounts[0] + 1;
            if (mode == Tamper.Asset) tTokens[0] = address(collateral);
            if (mode == Tamper.Hash) {
                tData = abi.encode(FlashLiquidator.Params(address(0), address(0), address(0), 1, 1, "", 0));
            }
            if (mode == Tamper.Shape) {
                tTokens = new address[](2);
                tTokens[0] = tokens[0];
                tTokens[1] = tokens[0];
            }
            if (pauseInLoan) target.setPaused(true);

            // The callback's own state change is rolled back by the catch, which
            // is what lets this contract observe the refusal and finish the loan.
            try FlashLiquidator(recipient).receiveFlashLoan(tTokens, tAmounts, fees, tData) {
                lastError = bytes4(0);
            } catch (bytes memory reason) {
                lastError = _selector(reason);
            }

            if (pauseInLoan) target.setPaused(false);
        }

        callbacks += 1;
    }

    /// A repeated callback after the initiation has been consumed.
    function probe(address[] calldata tokens, uint256[] calldata amounts, bytes calldata userData)
        external
        returns (bytes4)
    {
        uint256[] memory fees = new uint256[](1);
        try FlashLiquidator(target).receiveFlashLoan(tokens, amounts, fees, userData) {
            return bytes4(0);
        } catch (bytes memory reason) {
            return _selector(reason);
        }
    }

    function _selector(bytes memory data) internal pure returns (bytes4 sel) {
        if (data.length < 4) return bytes4(0);
        assembly {
            sel := mload(add(data, 32))
        }
    }
}

contract FlashLiquidatorAuditTest {
    AuditToken internal debt;
    AuditToken internal collateral;
    AuditVault internal vault;
    AuditPool internal pool;
    AuditRouter internal router;
    AuditOracle internal oracle;
    FlashLiquidator internal liquidator;

    address internal constant BORROWER = address(0xBEEF);
    uint256 internal constant LOAN = 100e18;
    uint256 internal constant SEIZED = 110e18;
    /// @dev Accepted distance below the oracle value, and the same number the
    ///      contract under test is deployed with.
    uint256 internal constant SLIPPAGE_BPS = 100;
    /// @dev 110 seized at equal prices, 1% slippage: 108.9 is the floor.
    uint256 internal constant FLOOR = 1089e17;

    // Error selectors by literal name: the suite must compile against the
    // pre-fix contract too, so a missing guard fails an assertion instead of the
    // build, and a renamed error cannot silently re-point an assertion.
    bytes4 internal constant NOT_PENDING = bytes4(keccak256("NotPending()"));
    bytes4 internal constant LOAN_SHAPE = bytes4(keccak256("LoanShape()"));
    bytes4 internal constant LOAN_ASSET = bytes4(keccak256("LoanAsset()"));
    bytes4 internal constant LOAN_AMOUNT = bytes4(keccak256("LoanAmount()"));
    bytes4 internal constant LOAN_HASH = bytes4(keccak256("LoanHash()"));
    bytes4 internal constant NO_PROFIT_FLOOR = bytes4(keccak256("NoProfitFloor()"));
    bytes4 internal constant BAD_PATH = bytes4(keccak256("BadPath()"));
    bytes4 internal constant BAD_PRICE = bytes4(keccak256("BadPrice()"));
    bytes4 internal constant DEADLINE_EXPIRED = bytes4(keccak256("DeadlineExpired()"));

    /// Foundry cheatcode address, declared locally: this suite has no forge-std.
    Vm internal constant vm = Vm(0x7109709ECfa91a80626fF3989D68f67F5b1DD12D);

    function _fresh() internal {
        debt = new AuditToken();
        collateral = new AuditToken();
        vault = new AuditVault();
        pool = new AuditPool(address(collateral), address(debt));
        router = new AuditRouter();
        oracle = new AuditOracle();
        // Equal prices and equal decimals: one unit of collateral is worth one
        // unit of debt, so the oracle floor is a number this file can compute.
        oracle.setPrice(address(debt), 1e8);
        oracle.setPrice(address(collateral), 1e8);
        liquidator = new FlashLiquidator(address(vault), address(pool), address(router), address(oracle), SLIPPAGE_BPS);

        debt.mint(address(vault), 1_000e18);
        debt.mint(address(router), 1_000e18);
        collateral.mint(address(pool), 1_000e18);
        pool.setSeized(SEIZED);
        router.setRate(1, 1);
    }

    function _params(uint256 minProfit, bytes memory swapPath)
        internal
        view
        returns (FlashLiquidator.Params memory)
    {
        return _paramsAt(minProfit, swapPath, block.timestamp + 300);
    }

    function _paramsAt(uint256 minProfit, bytes memory swapPath, uint256 deadline)
        internal
        view
        returns (FlashLiquidator.Params memory)
    {
        return FlashLiquidator.Params({
            collateralAsset: address(collateral),
            debtAsset: address(debt),
            user: BORROWER,
            debtToCover: LOAN,
            minProfit: minProfit,
            swapPath: swapPath,
            deadline: deadline
        });
    }

    function _path() internal view returns (bytes memory) {
        return abi.encodePacked(address(collateral), uint24(500), address(debt));
    }

    function _selfVault() internal returns (SelfVault sv) {
        sv = new SelfVault(pool, router, debt, collateral, oracle);
        debt.mint(address(sv), 1_000e18);
    }

    // -----------------------------------------------------------------------
    // AUDIT-1: the callback must be bound to an initiation by this contract.
    // -----------------------------------------------------------------------
    /// @notice A stranger opens a loan naming this contract as recipient. Before
    ///         the fix this liquidated the borrower; now it is refused.
    function testAUDIT_HijackedLoanIsRejected() public {
        _fresh();
        AuditAttacker attacker = new AuditAttacker();

        (bool ok, bytes memory data) = address(attacker).call(
            abi.encodeWithSelector(
                AuditAttacker.openLoan.selector,
                address(vault),
                address(liquidator),
                _one(address(debt)),
                _one(LOAN),
                abi.encode(_params(0, _path()))
            )
        );

        require(!ok, "a loan this contract never asked for was executed");
        require(_selector(data) == NOT_PENDING, "refused for the wrong reason");
        require(!pool.called(), "the pool was called by a hijacked loan");
    }

    /// @notice The pause is checked in the callback too: with the owner pausing,
    ///         no Vault path can drive the contract.
    function testAUDIT_PausedContractCannotBeDrivenThroughTheVault() public {
        _fresh();
        liquidator.setPaused(true);

        (bool directOk, bytes memory directData) = address(liquidator).call(
            abi.encodeWithSelector(FlashLiquidator.liquidate.selector, _params(0, _path()))
        );
        require(!directOk, "liquidate should revert while paused");
        require(_selector(directData) == FlashLiquidator.Paused.selector, "wrong error on the front door");

        AuditAttacker attacker = new AuditAttacker();
        (bool loanOk, ) = address(attacker).call(
            abi.encodeWithSelector(
                AuditAttacker.openLoan.selector,
                address(vault),
                address(liquidator),
                _one(address(debt)),
                _one(LOAN),
                abi.encode(_params(0, _path()))
            )
        );
        require(!loanOk, "a paused contract executed a Vault-initiated loan");
        require(!pool.called(), "the pool was called while paused");
        require(liquidator.paused(), "pause state changed");
    }

    /// @notice Revocation removes the key from both doors.
    function testAUDIT_RevokedOperatorCannotDriveTheContractThroughTheVault() public {
        _fresh();
        AuditAttacker revoked = new AuditAttacker();
        liquidator.setOperator(address(0));

        (bool ok, bytes memory data) = address(revoked).call(
            abi.encodeWithSelector(
                AuditAttacker.openLoan.selector,
                address(vault),
                address(liquidator),
                _one(address(debt)),
                _one(LOAN),
                abi.encode(_params(0, _path()))
            )
        );
        require(!ok, "a revoked operator drove the contract through the Vault");
        require(_selector(data) == NOT_PENDING, "refused for the wrong reason");
        require(!pool.called(), "the pool was called after revocation");
    }

    // -----------------------------------------------------------------------
    // FIX-1: the binding is one-shot and matched on shape, asset, amount, hash.
    // -----------------------------------------------------------------------
    /// @notice A second, identical callback in the same transaction has nothing
    ///         to match, because the initiation was consumed before the first one
    ///         made any external call.
    function testFIX1_SecondCallbackInTheSameTransactionIsRejected() public {
        _fresh();
        SelfVault sv = _selfVault();

        FlashLiquidator.Params memory p = _params(1, _path());
        bytes memory userData = abi.encode(p);

        sv.liquidate(p);
        require(pool.called(), "the legitimate liquidation did not run");

        bytes4 repeated = sv.probe(_one(address(debt)), _one(LOAN), userData);
        require(repeated == NOT_PENDING, "a repeated callback was accepted");

        // A different payload with no initiation is refused for the same reason.
        bytes4 fresh = sv.probe(_one(address(debt)), _one(LOAN), abi.encode(_params(2, _path())));
        require(fresh == NOT_PENDING, "an uninitiated payload was accepted");
    }

    /// @notice Every way the Vault can hand back a loan other than the one asked
    ///         for is refused, inside a live initiation.
    function testFIX1_TamperedLoanIsRejected() public {
        _fresh();
        SelfVault sv = _selfVault();

        sv.setTamper(SelfVault.Tamper.Amount);
        sv.liquidate(_params(1, _path()));
        require(sv.lastError() == LOAN_AMOUNT, "wrong amount was accepted");

        sv.setTamper(SelfVault.Tamper.Asset);
        sv.liquidate(_params(1, _path()));
        require(sv.lastError() == LOAN_ASSET, "wrong asset was accepted");

        sv.setTamper(SelfVault.Tamper.Hash);
        sv.liquidate(_params(1, _path()));
        require(sv.lastError() == LOAN_HASH, "wrong userData was accepted");

        sv.setTamper(SelfVault.Tamper.Shape);
        sv.liquidate(_params(1, _path()));
        require(sv.lastError() == LOAN_SHAPE, "a multi-token loan was accepted");

        require(!pool.called(), "a tampered loan reached the pool");
        // Every refusal was a refusal, not a partial run: nothing was seized.
        require(collateral.balanceOf(address(sv)) == 0, "the harness gained collateral");
    }

    /// @notice The callback refuses while paused even though `liquidate` already
    ///         passed its own check — the loan is paused mid-flight.
    function testFIX1_CallbackRefusesWhilePaused() public {
        _fresh();
        SelfVault sv = _selfVault();

        sv.setPauseInLoan(true);
        sv.liquidate(_params(1, _path()));
        require(sv.lastError() == FlashLiquidator.Paused.selector, "the callback ran while paused");
        require(!pool.called(), "the pool was called while paused");
    }

    // -----------------------------------------------------------------------
    // AUDIT-2: caller-chosen economics. Still open until the oracle bound lands.
    // -----------------------------------------------------------------------
    /// @notice A stolen operator key used to liquidate into a pool it owned and
    ///         keep the whole bonus, because break-even was the only bound. The
    ///         oracle floor now refuses the dump.
    function testAUDIT_StolenOperatorCannotDumpIntoItsOwnPool() public {
        _fresh();
        AuditActor thief = new AuditActor();
        liquidator.setOperator(address(thief));

        // The thief's pool buys 110 collateral for 100 debt: break-even, and far
        // below what the oracle says the seizure is worth.
        router.setRate(100, 110);

        (bool ok, ) = address(thief).call(
            abi.encodeWithSelector(AuditActor.callLiquidate.selector, liquidator, _params(1, _path()))
        );

        require(!ok, "the dump below the oracle floor was executed");
        require(!pool.called(), "the liquidation was not rolled back");
        require(collateral.balanceOf(address(router)) == 0, "thief pool kept the collateral");
        require(debt.balanceOf(address(this)) == 0, "owner was paid from a reverted trade");
    }

    /// @notice A thin margin above break-even used to hand the rest of the bonus
    ///         to whoever chose the route. The oracle floor takes that back.
    function testAUDIT_MinProfitFloorIsBackedByTheOracleFloor() public {
        _fresh();
        AuditActor thief = new AuditActor();
        liquidator.setOperator(address(thief));

        // 105 is above break-even and above the 5-unit floor, but below 108.9.
        router.setRate(105, 110);

        (bool ok, ) = address(thief).call(
            abi.encodeWithSelector(AuditActor.callLiquidate.selector, liquidator, _params(5e18, _path()))
        );

        require(!ok, "a sale below the oracle floor was executed");
        require(collateral.balanceOf(address(router)) == 0, "thief pool kept the collateral");
    }

    // -----------------------------------------------------------------------
    // FIX-2: the economics are on-chain, not in the caller's calldata.
    // -----------------------------------------------------------------------
    function testFIX2_ZeroProfitFloorIsRejected() public {
        _fresh();
        (bool ok, bytes memory data) = address(liquidator).call(
            abi.encodeWithSelector(FlashLiquidator.liquidate.selector, _params(0, _path()))
        );
        require(!ok, "a zero profit floor was accepted");
        require(_selector(data) == NO_PROFIT_FLOOR, "wrong error for a zero floor");
    }

    function testFIX2_PathEndpointsAreEnforced() public {
        _fresh();
        bytes memory wrongFirst = abi.encodePacked(address(debt), uint24(500), address(debt));
        bytes memory wrongLast = abi.encodePacked(address(collateral), uint24(500), address(collateral));
        bytes memory wrongLength = abi.encodePacked(address(collateral), uint24(500));

        for (uint256 i = 0; i < 3; i++) {
            bytes memory path = i == 0 ? wrongFirst : i == 1 ? wrongLast : wrongLength;
            (bool ok, bytes memory data) = address(liquidator).call(
                abi.encodeWithSelector(FlashLiquidator.liquidate.selector, _params(1, path))
            );
            require(!ok, "a malformed route was accepted");
            require(_selector(data) == BAD_PATH, "wrong error for a malformed route");
        }
    }

    /// @notice The floor is precise, not merely restrictive: exactly the oracle
    ///         value minus slippage clears, one unit less does not.
    function testFIX2_OracleFloorIsTheBindingBound() public {
        _fresh();
        uint256 ownerBefore = debt.balanceOf(address(this));

        router.setRate(989, 1000); // 108.79 < 108.9
        (bool below, ) = address(liquidator).call(
            abi.encodeWithSelector(FlashLiquidator.liquidate.selector, _params(1, _path()))
        );
        require(!below, "a sale below the oracle floor was executed");

        router.setRate(99, 100); // exactly 108.9
        liquidator.liquidate(_params(1, _path()));

        require(debt.balanceOf(address(this)) == ownerBefore + 89e17, "profit at the floor is wrong");
        require(router.lastAmountIn() == SEIZED, "the seizure was not sold");
    }

    function testFIX2_ZeroOraclePriceIsRefused() public {
        _fresh();
        oracle.setPrice(address(collateral), 0);

        (bool ok, bytes memory data) = address(liquidator).call(
            abi.encodeWithSelector(FlashLiquidator.liquidate.selector, _params(1, _path()))
        );
        require(!ok, "a zero oracle price produced a free sale");
        require(_selector(data) == BAD_PRICE, "wrong error for a broken feed");
    }

    // -----------------------------------------------------------------------
    // AUDIT-4: funds and approvals.
    // -----------------------------------------------------------------------
    /// @notice Stranded collateral is no longer reachable by a stranger.
    function testAUDIT_StrandedCollateralCannotBeDrainedByAStranger() public {
        _fresh();
        collateral.mint(address(liquidator), 50e18);

        AuditAttacker attacker = new AuditAttacker();
        (bool ok, ) = address(attacker).call(
            abi.encodeWithSelector(
                AuditAttacker.openLoan.selector,
                address(vault),
                address(liquidator),
                _one(address(debt)),
                _one(uint256(1)),
                abi.encode(
                    FlashLiquidator.Params({
                        collateralAsset: address(collateral),
                        debtAsset: address(debt),
                        user: BORROWER,
                        debtToCover: 1,
                        minProfit: 0,
                        swapPath: _path(),
                        deadline: block.timestamp + 300
                    })
                )
            )
        );

        require(!ok, "a stranger drove the contract");
        require(collateral.balanceOf(address(liquidator)) == 50e18, "stranded collateral was taken");
    }

    /// @notice Aave caps the pull, and the unused approval used to outlive the
    ///         liquidation as a standing allowance. It is cleared now.
    function testAUDIT_PoolAllowanceIsClearedAfterCappedLiquidation() public {
        _fresh();
        pool.setCap(60e18);

        liquidator.liquidate(_params(1, _path()));

        require(pool.pulled() == 60e18, "pool did not cap the pull");
        require(
            debt.allowance(address(liquidator), address(pool)) == 0,
            "a standing allowance to the Aave Pool survived"
        );
    }

    /// @notice The swap used to take the whole collateral balance, so any dust
    ///         sent by mistake was sold with the seizure. Only the delta moves now.
    function testAUDIT_DustCollateralIsNotSwapped() public {
        _fresh();
        collateral.mint(address(liquidator), 5e18);

        liquidator.liquidate(_params(1, _path()));

        require(router.lastAmountIn() == SEIZED, "more than the seizure was swapped");
        require(collateral.balanceOf(address(liquidator)) == 5e18, "stranded collateral left with the swap");
    }

    // -----------------------------------------------------------------------
    // FIX-4: fund handling.
    // -----------------------------------------------------------------------
    function testFIX4_NoAllowanceOutlivesTheLiquidation() public {
        _fresh();
        pool.setCap(60e18); // the cap is what creates the residual in the first place

        liquidator.liquidate(_params(1, _path()));

        require(debt.allowance(address(liquidator), address(pool)) == 0, "pool allowance survived");
        require(
            collateral.allowance(address(liquidator), address(router)) == 0,
            "router allowance survived"
        );
    }

    // -----------------------------------------------------------------------
    // FIX-5: the swap expires instead of executing late.
    // -----------------------------------------------------------------------
    function testFIX5_ExpiredDeadlineIsRefused() public {
        _fresh();
        uint256 deadline = block.timestamp + 300;
        vm.warp(deadline + 1);

        (bool ok, bytes memory data) = address(liquidator).call(
            abi.encodeWithSelector(FlashLiquidator.liquidate.selector, _paramsAt(1, _path(), deadline))
        );
        require(!ok, "an expired payload was executed");
        require(_selector(data) == DEADLINE_EXPIRED, "wrong error for an expired payload");
        require(!pool.called(), "the liquidation ran before the deadline check");
    }

    /// @notice The deadline reaches the router, through the only entry point that
    ///         enforces one, rather than being checked here and then ignored.
    function testFIX5_DeadlineIsHandedToTheRouter() public {
        _fresh();
        uint256 deadline = block.timestamp + 300;

        liquidator.liquidate(_paramsAt(1, _path(), deadline));

        require(router.multicalls() == 1, "the swap did not go through multicall");
        require(router.lastDeadline() == deadline, "the router received a different deadline");
    }

    function testFIX4_OnlyTheSeizureIsSold() public {
        _fresh();
        collateral.mint(address(liquidator), 7e18);

        uint256 ownerBefore = debt.balanceOf(address(this));
        liquidator.liquidate(_params(1, _path()));

        require(router.lastAmountIn() == SEIZED, "the delta was not the amount sold");
        require(collateral.balanceOf(address(liquidator)) == 7e18, "the stranded balance was spent");
        // The pre-existing balance did not become profit either: 110 sold, 100 owed.
        require(debt.balanceOf(address(this)) == ownerBefore + 10e18, "profit included stranded value");
    }

    // -----------------------------------------------------------------------
    // Helpers
    // -----------------------------------------------------------------------
    function _selector(bytes memory data) internal pure returns (bytes4 sel) {
        if (data.length < 4) return bytes4(0);
        assembly {
            sel := mload(add(data, 32))
        }
    }

    function _one(uint256 value) internal pure returns (uint256[] memory arr) {
        arr = new uint256[](1);
        arr[0] = value;
    }

    function _one(address value) internal pure returns (address[] memory arr) {
        arr = new address[](1);
        arr[0] = value;
    }
}

interface Vm {
    function warp(uint256 timestamp) external;
}

/// Any address except the owner.
contract AuditActor {
    function callLiquidate(FlashLiquidator target, FlashLiquidator.Params calldata p) external {
        target.liquidate(p);
    }
}
