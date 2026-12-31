// SPDX-License-Identifier: MIT
// PURPOSE: Solidity source Flash Liquidator for aave-keeper-base.
// ---------------------------------------------------------------------------
// NOT THE CANONICAL CONTRACT. Reference only: nothing here builds, tests or
// deploys this file (foundry compiles `contracts/`, solcjs compiles the
// canonical path, and scripts/contracts-check.mjs fails if a .sol appears
// anywhere else).
//
// What it is: the first complete implementation of the liquidator, written and
// then audited on branch `freebuff/f0d97a7bf7a5eb0781a35384` (fix commits
// e1d987f..20ef4c3). `FlashLiquidator.audit.t.sol` beside it is the adversarial
// suite that pins it, seven exploits of which six became refusals.
//
// What it does not do: it has no owner-set floor in basis points and no
// `setMinProfitBps`; its slippage band is fixed at deploy and `minProfit` travels
// inside the call parameters, so the caller keeps a say in the economics that the
// canonical contract takes away. It also has no path-endpoint check and no
// on-chain asset policy.
//
// Why it is not canonical: `contracts/FlashLiquidator.sol` is the maintained
// design — the owner prices the floor in bps, the caller cannot lower it, and the
// deploy script, the tests and the docs all point at that file. Both designs bind
// the callback to a one-shot hash, measure the seizure as a delta and clear their
// allowances; only one of them is kept.
//
// Do not deploy this. If it and the canonical contract disagree, the canonical
// one is right.
// ---------------------------------------------------------------------------pragma solidity ^0.8.24;

/// Minimal interfaces — no external dependencies, so this compiles standalone.
interface IERC20Like {
    function balanceOf(address account) external view returns (uint256);
    function decimals() external view returns (uint8);
    function approve(address spender, uint256 amount) external returns (bool);
    function transfer(address to, uint256 amount) external returns (bool);
}

/// Aave V3 oracle: prices in the pool's base currency (USD, 8 decimals on Base).
interface IAaveOracle {
    function getAssetPrice(address asset) external view returns (uint256);
}

interface IBalancerVault {
    function flashLoan(
        address recipient,
        address[] calldata tokens,
        uint256[] calldata amounts,
        bytes calldata userData
    ) external;
}

interface IAavePool {
    function liquidationCall(
        address collateralAsset,
        address debtAsset,
        address user,
        uint256 debtToCover,
        bool receiveAToken
    ) external;
}

/// Uniswap V3 SwapRouter02. Note: unlike the original SwapRouter, this struct
/// carries no deadline field.
interface ISwapRouter02 {
    struct ExactInputParams {
        bytes path;
        address recipient;
        uint256 amountIn;
        uint256 amountOutMinimum;
    }

    function exactInput(ExactInputParams calldata params) external payable returns (uint256 amountOut);

    /// @dev SwapRouter02 carries no deadline in `ExactInputParams`: it enforces
    ///      one in `multicall(uint256,bytes[])`, which is why the swap goes
    ///      through here instead of calling `exactInput` directly.
    function multicall(uint256 deadline, bytes[] calldata data) external payable returns (bytes[] memory results);
}

/**
 * @title FlashLiquidator
 * @notice Liquidates an unhealthy Aave V3 position using a Balancer V2 flash
 *         loan, so the keeper needs no working capital.
 *
 * Flow, all inside one transaction:
 *   1. Borrow exactly `debtToCover` of the debt asset from the Balancer Vault.
 *   2. Approve the Aave Pool and call `liquidationCall`, receiving the
 *      underlying collateral.
 *   3. Swap the seized collateral back into the debt asset on Uniswap V3,
 *      with `amountOutMinimum` set to loan + fee + minProfit. If the market
 *      cannot deliver that, the swap reverts and nothing happens.
 *   4. Repay the Vault, send the remaining profit to the owner.
 *
 * Safety properties:
 *   - `receiveFlashLoan` is callable only by the Balancer Vault, and only for a
 *     loan this contract initiated in this transaction. `liquidate` records a
 *     one-shot hash of the userData plus the expected asset and amount; the
 *     callback verifies all three and consumes them before any external call,
 *     so a second callback in the same transaction finds nothing to match.
 *     Verifying the caller alone is not enough: Balancer's `flashLoan` is
 *     permissionless and forwards `userData` verbatim, so anyone could name this
 *     contract as the recipient.
 *   - The callback refuses to run while paused, so the pause covers both doors.
 *   - `liquidate` is callable only by the owner or its operator (the hot keeper
 *     key). The caller no longer chooses the economics: the swap must return at
 *     least the Aave-oracle value of the seized collateral minus
 *     `maxSlippageBps`, and at least loan + fee + minProfit (which must be
 *     non-zero), and the route must start at the collateral and end at the debt
 *     asset. A stolen operator key can waste its own gas and can extract at most
 *     the slippage band, never the liquidation bonus.
 *   - The owner can revoke the operator and pause every liquidation in one
 *     transaction; the pause blocks the owner too.
 *   - The contract holds no funds between transactions; profit is forwarded
 *     in the same call that earns it. `rescueToken` exists only for dust sent
 *     here by mistake.
 *   - Every failure reverts the whole transaction, including the liquidation.
 */
contract FlashLiquidator {
    error NotVault();
    error NotOwner();
    error NotOperator();
    error Paused();
    error ZeroAddress();
    /// @dev No initiation is pending, or the one that was is already consumed.
    error NotPending();
    error LoanShape();
    error LoanAsset();
    error LoanAmount();
    error LoanHash();
    error NotProfitable(uint256 available, uint256 required);
    error ApproveFailed();
    error TransferFailed();
    /// @dev A trade with no profit floor is not a trade this contract will run.
    error NoProfitFloor();
    error ZeroAmount();
    /// @dev The swap route must start at the collateral and end at the debt asset.
    error BadPath();
    /// @dev An oracle answer of zero is a broken feed, not a free liquidation.
    error BadPrice();
    error BadConfig();
    /// @dev The swap (or the whole call) was included after its deadline.
    error DeadlineExpired();

    /// @notice Emitted once per successful liquidation, after the profit is paid.
    /// @dev Every number here is measured inside this transaction, so the keeper
    ///      can reconcile the receipt against what it asked for: what Aave
    ///      actually covered, what was seized, what Balancer charged, what the
    ///      owner was paid.
    event Liquidated(
        address indexed user,
        address indexed debtAsset,
        address indexed collateralAsset,
        uint256 debtCovered,
        uint256 collateralSeized,
        uint256 flashFee,
        uint256 profit
    );

    /// @notice A liquidation was initiated: the callback will only accept a loan
    ///         matching this hash, asset and amount, exactly once.
    event LiquidationInitiated(
        address indexed user,
        address indexed debtAsset,
        address indexed collateralAsset,
        uint256 debtToCover,
        bytes32 paramsHash
    );

    /// @notice The hot keeper key changed. Zero means only the owner may liquidate.
    event OperatorChanged(address indexed operator);

    /// @notice The circuit breaker changed. True blocks every liquidation.
    event PausedChanged(bool paused);

    /// @notice Tokens stranded in this contract were returned to the owner's chosen address.
    event Rescued(address indexed token, address indexed to, uint256 amount);

    /// @dev Hard ceiling on the constructor's slippage band: a mis-deploy may not
    ///      hand a caller 100% of the seizure as "slippage".
    uint256 public constant MAX_SLIPPAGE_BPS_CEILING = 2_000;

    IBalancerVault public immutable vault;
    IAavePool public immutable pool;
    ISwapRouter02 public immutable router;
    /// @notice Aave's price source for the collateral/debt pair. The same feed
    ///         that decides whether a position is liquidatable, so the floor the
    ///         swap must clear is the number the protocol itself uses.
    IAaveOracle public immutable oracle;
    /// @notice How far below the oracle value of the seizure the swap may clear.
    ///         This is the only economic freedom left to the caller.
    uint256 public immutable maxSlippageBps;
    /// @notice Cold key: receives every profit and is the only address that can
    ///         change the operator or the pause.
    address public immutable owner;
    /// @notice Hot keeper key. May liquidate; can never move funds to itself.
    address public operator;
    /// @notice Owner-controlled circuit breaker, checked before the flash loan
    ///         and again in the callback.
    bool public paused;

    /// @dev One-shot initiation binding: the hash of the userData this contract
    ///      asked the Vault to hand back, plus the loan it asked for.
    bytes32 public pendingHash;
    address public pendingToken;
    uint256 public pendingAmount;

    struct Params {
        address collateralAsset;
        address debtAsset;
        address user;
        uint256 debtToCover;
        uint256 minProfit;
        bytes swapPath;
        /// @dev Unix seconds. Bound into the initiation hash, checked here and
        ///      handed to the router, which refuses a late inclusion itself.
        uint256 deadline;
    }

    constructor(address vault_, address pool_, address router_, address oracle_, uint256 maxSlippageBps_) {
        if (vault_ == address(0) || pool_ == address(0) || router_ == address(0) || oracle_ == address(0)) {
            revert ZeroAddress();
        }
        if (maxSlippageBps_ > MAX_SLIPPAGE_BPS_CEILING) revert BadConfig();
        vault = IBalancerVault(vault_);
        pool = IAavePool(pool_);
        router = ISwapRouter02(router_);
        oracle = IAaveOracle(oracle_);
        maxSlippageBps = maxSlippageBps_;
        owner = msg.sender;
        operator = msg.sender;
    }

    /// @notice Entry point. Requests the flash loan; everything else happens in the callback.
    function liquidate(Params calldata p) external {
        if (msg.sender != owner && msg.sender != operator) revert NotOperator();
        if (paused) revert Paused();
        // One initiation at a time: a nested `liquidate` would overwrite the
        // binding the outer callback is still entitled to.
        if (pendingHash != 0) revert NotPending();
        // Economics the caller may no longer leave to the swap: a live floor, a
        // real repayment, and a route that actually converts the collateral it
        // seizes into the debt it must repay.
        if (p.debtToCover == 0) revert ZeroAmount();
        if (p.minProfit == 0) revert NoProfitFloor();
        if (p.deadline < block.timestamp) revert DeadlineExpired();
        _checkPath(p.swapPath, p.collateralAsset, p.debtAsset);

        bytes memory userData = abi.encode(p);
        pendingHash = keccak256(userData);
        pendingToken = p.debtAsset;
        pendingAmount = p.debtToCover;

        emit LiquidationInitiated(p.user, p.debtAsset, p.collateralAsset, p.debtToCover, pendingHash);

        address[] memory tokens = new address[](1);
        tokens[0] = p.debtAsset;
        uint256[] memory amounts = new uint256[](1);
        amounts[0] = p.debtToCover;

        vault.flashLoan(address(this), tokens, amounts, userData);

        // The callback consumes the binding; clearing again here means no
        // residue is possible even if a future refactor stops doing it there.
        _clearPending();
    }

    /// @notice Sets the hot keeper key. Owner-only; zero revokes liquidation rights.
    function setOperator(address operator_) external {
        if (msg.sender != owner) revert NotOwner();
        operator = operator_;
        emit OperatorChanged(operator_);
    }

    /// @notice Owner-only circuit breaker. Paused stops liquidations for everyone.
    function setPaused(bool paused_) external {
        if (msg.sender != owner) revert NotOwner();
        paused = paused_;
        emit PausedChanged(paused_);
    }

    /// @notice Returns tokens stranded in this contract. The contract never holds
    ///         funds between liquidations, so this is for dust sent by mistake.
    function rescueToken(address token, address to, uint256 amount) external {
        if (msg.sender != owner) revert NotOwner();
        if (to == address(0)) revert ZeroAddress();
        _transfer(token, to, amount);
        emit Rescued(token, to, amount);
    }

    /// @notice Balancer Vault callback. Must return `amounts + feeAmounts` to the Vault.
    function receiveFlashLoan(
        address[] calldata tokens,
        uint256[] calldata amounts,
        uint256[] calldata feeAmounts,
        bytes calldata userData
    ) external {
        if (msg.sender != address(vault)) revert NotVault();
        if (paused) revert Paused();

        // The caller is the Vault, but that only proves a loan exists: the Vault
        // lends to any recipient with any userData. These checks prove the loan
        // is the one this contract asked for, once.
        if (pendingHash == 0) revert NotPending();
        if (tokens.length != 1 || amounts.length != 1 || feeAmounts.length != 1) revert LoanShape();
        if (tokens[0] != pendingToken) revert LoanAsset();
        if (amounts[0] != pendingAmount) revert LoanAmount();
        if (keccak256(userData) != pendingHash) revert LoanHash();

        // Consumed before any external call: a second callback in this
        // transaction finds no initiation to match, and neither does a later one.
        _clearPending();

        Params memory p = abi.decode(userData, (Params));
        uint256 owed = amounts[0] + feeAmounts[0];
        uint256 required = owed + p.minProfit;

        _approve(p.debtAsset, address(pool), p.debtToCover);

        // Aave caps `debtToCover` at what the close factor allows instead of
        // reverting, so the balance move is measured to report what was really
        // covered rather than what was requested.
        (uint256 covered, uint256 seized) =
            _liquidateAndMeasure(p.collateralAsset, p.debtAsset, p.user, p.debtToCover);

        // Aave spent at most `covered` of that approval, and the difference is a
        // standing allowance on this contract. Clear it: a leftover approval is a
        // permanent risk, and on a token that requires a zero-first approve it
        // would brick the next liquidation of the same asset.
        _approve(p.debtAsset, address(pool), 0);

        if (seized > 0) {
            // Two floors, whichever is stricter: the economics the owner asked
            // for (loan + fee + profit) and the market value the Aave oracle
            // says the seizure is worth. Without the second one the caller's
            // route is the only price, which is the whole bonus for the taking.
            uint256 oracleFloor = _oracleFloor(p.collateralAsset, p.debtAsset, seized);
            uint256 minOut = oracleFloor > required ? oracleFloor : required;

            // Expired rather than executed late: a payload that sat in a mempool
            // while the pool moved must not be filled at whatever the floor was
            // worth when it was signed. The router checks the same deadline; the
            // check here gives the operator a precise error instead of a revert
            // deep inside the router.
            if (block.timestamp > p.deadline) revert DeadlineExpired();

            _approve(p.collateralAsset, address(router), seized);
            bytes[] memory calls = new bytes[](1);
            calls[0] = abi.encodeCall(
                ISwapRouter02.exactInput,
                (ISwapRouter02.ExactInputParams({
                    path: p.swapPath,
                    recipient: address(this),
                    amountIn: seized,
                    amountOutMinimum: minOut
                }))
            );
            router.multicall(p.deadline, calls);
            // The router consumed the approval; zero it anyway so no allowance to
            // a third party outlives the call that needed it.
            _approve(p.collateralAsset, address(router), 0);
        }

        uint256 balance = IERC20Like(p.debtAsset).balanceOf(address(this));
        if (balance < required) revert NotProfitable(balance, required);

        _transfer(p.debtAsset, address(vault), owed);

        uint256 profit = balance - owed;
        if (profit > 0) _transfer(p.debtAsset, owner, profit);

        _emitLiquidated(p, covered, seized, feeAmounts[0], profit);
    }

    /// @dev Value of `collateralAmount` in debt-asset units, per the Aave oracle,
    ///      less the allowed slippage. Never zero: a zero price is a broken feed.
    function _oracleFloor(address collateralAsset, address debtAsset, uint256 collateralAmount)
        private
        view
        returns (uint256)
    {
        uint256 collateralPrice = oracle.getAssetPrice(collateralAsset);
        uint256 debtPrice = oracle.getAssetPrice(debtAsset);
        if (collateralPrice == 0 || debtPrice == 0) revert BadPrice();

        uint256 collateralValue =
            (collateralAmount * collateralPrice) / (10 ** IERC20Like(collateralAsset).decimals());
        uint256 grossOut = (collateralValue * (10 ** IERC20Like(debtAsset).decimals())) / debtPrice;
        return (grossOut * (10_000 - maxSlippageBps)) / 10_000;
    }

    /// @dev A Uniswap V3 packed path is token(20) fee(3) token(20) [+ fee(3) token(20)].
    ///      The router pulls the *first* token and pays the *last*, so anything
    ///      else would sell an asset this contract never seized.
    function _checkPath(bytes calldata path, address collateralAsset, address debtAsset) private pure {
        if (path.length != 43 && path.length != 66) revert BadPath();
        address first;
        address last;
        assembly {
            first := shr(96, calldataload(path.offset))
            last := shr(96, calldataload(add(path.offset, sub(path.length, 20))))
        }
        if (first != collateralAsset || last != debtAsset) revert BadPath();
    }

    /// @dev Consumes the one-shot initiation. Cheap when already zero.
    function _clearPending() private {
        delete pendingHash;
        delete pendingToken;
        delete pendingAmount;
    }

    /// @dev Emitting from a helper keeps the callback inside the stack limit:
    ///      the eight-argument log expression on top of its existing locals was
    ///      reported as stack-too-deep without via-ir, and the deploy build must
    ///      use the same compiler settings as the tests.
    function _emitLiquidated(
        Params memory p,
        uint256 covered,
        uint256 seized,
        uint256 flashFee,
        uint256 profit
    ) private {
        emit Liquidated(p.user, p.debtAsset, p.collateralAsset, covered, seized, flashFee, profit);
    }

    /// @dev Kept separate from the callback: two extra locals there cost more
    ///      stack than the callback has (solc reported stack-too-deep).
    /// @dev Measured both ways: what Aave took, and what it actually delivered.
    ///      The collateral figure is a delta, not the contract's balance, so dust
    ///      that was already here is never sold as part of this seizure.
    function _liquidateAndMeasure(
        address collateralAsset,
        address debtAsset,
        address user,
        uint256 debtToCover
    ) private returns (uint256 covered, uint256 seized) {
        uint256 debtBefore = IERC20Like(debtAsset).balanceOf(address(this));
        uint256 collateralBefore = IERC20Like(collateralAsset).balanceOf(address(this));

        pool.liquidationCall(collateralAsset, debtAsset, user, debtToCover, false);

        uint256 debtAfter = IERC20Like(debtAsset).balanceOf(address(this));
        uint256 collateralAfter = IERC20Like(collateralAsset).balanceOf(address(this));
        covered = debtBefore > debtAfter ? debtBefore - debtAfter : 0;
        seized = collateralAfter > collateralBefore ? collateralAfter - collateralBefore : 0;
    }

    function _approve(address token, address spender, uint256 amount) private {
        (bool ok, bytes memory data) =
            token.call(abi.encodeWithSelector(IERC20Like.approve.selector, spender, amount));
        if (!ok || (data.length != 0 && !abi.decode(data, (bool)))) revert ApproveFailed();
    }

    function _transfer(address token, address to, uint256 amount) private {
        (bool ok, bytes memory data) =
            token.call(abi.encodeWithSelector(IERC20Like.transfer.selector, to, amount));
        if (!ok || (data.length != 0 && !abi.decode(data, (bool)))) revert TransferFailed();
    }
}
