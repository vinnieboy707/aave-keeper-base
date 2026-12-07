// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// Minimal interfaces — no external dependencies, so this compiles standalone.
interface IERC20Like {
    function balanceOf(address account) external view returns (uint256);
    function decimals() external view returns (uint8);
    function approve(address spender, uint256 amount) external returns (bool);
    function transfer(address to, uint256 amount) external returns (bool);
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

/// AaveOracle — prices in the pool's base currency (USD, 8 decimals on Base).
interface IAaveOracle {
    function getAssetPrice(address asset) external view returns (uint256);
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

    /// @dev The only place SwapRouter02 enforces a deadline: `ExactInputParams`
    ///      has none, so the swap is submitted through here with our deadline.
    function multicall(uint256 deadline, bytes[] calldata data) external payable returns (bytes[] memory results);
}

/**
 * @title FlashLiquidator
 * @notice Liquidates an unhealthy Aave V3 position using a Balancer V2 flash
 *         loan, so the keeper needs no working capital.
 *
 * Flow, all inside one transaction:
 *   1. `liquidate` records a one-shot hash of its parameters, then borrows
 *      exactly `debtToCover` of the debt asset from the Balancer Vault.
 *   2. The Vault callback checks that hash, the pause, then approves the Aave
 *      Pool and calls `liquidationCall`, receiving the underlying collateral.
 *   3. The seized collateral is swapped back into the debt asset on Uniswap V3,
 *      with `amountOutMinimum` set to loan + fee + an owner-set floor priced
 *      from the Aave oracle. If the market cannot deliver that, the swap
 *      reverts and nothing happens.
 *   4. Repay the Vault, send the remaining profit to the owner.
 *
 * Safety properties:
 *   - `receiveFlashLoan` is callable only by the Balancer Vault, and only for the
 *     parameters `liquidate` just hashed. Balancer flash loans are permissionless,
 *     so without that binding any address could drive this contract's callback
 *     with parameters of its own choosing.
 *   - The callback re-checks `paused`, so the circuit breaker stops a third party
 *     as well as the owner and the operator.
 *   - `liquidate` is callable only by the owner or its operator (the hot keeper
 *     key). The owner is immutable and receives every profit. The operator
 *     chooses the swap route, so the profit floor is owner-set and priced from
 *     the oracle: a compromised operator can waste its own gas, but it cannot
 *     route the bonus into its own liquidity below that floor.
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
    error NotProfitable(uint256 available, uint256 required);
    error ApproveFailed();
    error TransferFailed();
    /// The callback was invoked for parameters this contract did not just send.
    error NotPending();
    /// The liquidation or its swap was included after the signed deadline.
    error DeadlineExpired();
    /// The oracle answered zero for an asset the floor is priced from.
    error BadPrice();
    /// A token returned decimals outside the range a price can be scaled by.
    error BadDecimals();
    /// A basis-point value above 100%.
    error BadBps();
    /// The owner and the operator must be different keys: one key holding both is
    /// the arrangement the split exists to prevent.
    error BadRoles();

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

    /// @notice The hot keeper key changed. Zero means only the owner may liquidate.
    event OperatorChanged(address indexed operator);

    /// @notice The circuit breaker changed. True blocks every liquidation.
    event PausedChanged(bool paused);

    /// @notice The owner-set profit floor changed, in basis points of seized value.
    event MinProfitBpsChanged(uint256 minProfitBps);

    /// @notice Tokens stranded in this contract were returned to the owner's chosen address.
    event Rescued(address indexed token, address indexed to, uint256 amount);

    IBalancerVault public immutable vault;
    IAavePool public immutable pool;
    ISwapRouter02 public immutable router;
    IAaveOracle public immutable oracle;
    /// @notice Cold key: receives every profit and is the only address that can
    ///         change the operator, the pause or the profit floor.
    address public immutable owner;
    /// @notice Hot keeper key. May liquidate; can never move funds to itself.
    address public operator;
    /// @notice Owner-controlled circuit breaker, checked before the flash loan
    ///         and again inside the callback.
    bool public paused;
    /// @notice Minimum profit as basis points of the seized collateral's oracle
    ///         value. Owner-set, so a caller cannot lower the floor it is paid under.
    uint256 public minProfitBps;
    /// @notice Hash of the parameters `liquidate` is currently executing. Set
    ///         before the Vault call and consumed by the callback, so a callback
    ///         this contract did not initiate cannot run.
    bytes32 public pending;

    struct Params {
        address collateralAsset;
        address debtAsset;
        address user;
        uint256 debtToCover;
        bytes swapPath;
        /// @dev Unix seconds. Bound into the initiation hash, checked here and
        ///      again before the swap, and handed to the router, which refuses a
        ///      late inclusion itself.
        uint256 deadline;
    }

    /// @param owner_ The cold key: the only admin and the only address profit is
    ///        paid to. A constructor argument rather than `msg.sender`, so the
    ///        deployment can be signed on the keeper host by the hot key without
    ///        making that key the owner.
    /// @param operator_ The hot keeper key. May liquidate; can never move funds to
    ///        itself. Must differ from `owner_`.
    constructor(
        address owner_,
        address operator_,
        address vault_,
        address pool_,
        address router_,
        address oracle_,
        uint256 minProfitBps_
    ) {
        if (owner_ == address(0)) revert ZeroAddress();
        if (operator_ == owner_) revert BadRoles();
        if (vault_ == address(0) || pool_ == address(0) || router_ == address(0) || oracle_ == address(0)) {
            revert ZeroAddress();
        }
        if (minProfitBps_ > 10_000) revert BadBps();
        owner = owner_;
        operator = operator_;
        vault = IBalancerVault(vault_);
        pool = IAavePool(pool_);
        router = ISwapRouter02(router_);
        oracle = IAaveOracle(oracle_);
        minProfitBps = minProfitBps_;
    }

    /// @notice Entry point. Requests the flash loan; everything else happens in the callback.
    function liquidate(Params calldata p) external {
        if (msg.sender != owner && msg.sender != operator) revert NotOperator();
        if (paused) revert Paused();
        // Expire rather than execute late: a payload that sat in a mempool while
        // the pool moved must not be filled at the floor it was signed against.
        if (block.timestamp > p.deadline) revert DeadlineExpired();

        bytes memory data = abi.encode(p);
        pending = keccak256(data);

        address[] memory tokens = new address[](1);
        tokens[0] = p.debtAsset;
        uint256[] memory amounts = new uint256[](1);
        amounts[0] = p.debtToCover;

        vault.flashLoan(address(this), tokens, amounts, data);

        // The callback consumes the hash. Clearing it again is defensive: a Vault
        // that returned without calling back would otherwise leave a live hash
        // behind for the rest of the block.
        pending = bytes32(0);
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

    /// @notice Owner-only profit floor, as basis points of the seized collateral's
    ///         oracle value. Raising it tightens the guarantee the owner is paid
    ///         under; lowering it to zero disables the on-chain floor.
    function setMinProfitBps(uint256 minProfitBps_) external {
        if (msg.sender != owner) revert NotOwner();
        if (minProfitBps_ > 10_000) revert BadBps();
        minProfitBps = minProfitBps_;
        emit MinProfitBpsChanged(minProfitBps_);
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
    /// @dev Three guards, in this order: the Vault, the one-shot hash, the pause.
    ///      The hash is cleared before any external call, so a token or router that
    ///      re-enters cannot replay it.
    function receiveFlashLoan(
        address[] calldata,
        uint256[] calldata amounts,
        uint256[] calldata feeAmounts,
        bytes calldata userData
    ) external {
        if (msg.sender != address(vault)) revert NotVault();
        if (keccak256(userData) != pending) revert NotPending();
        pending = bytes32(0);
        if (paused) revert Paused();

        Params memory p = abi.decode(userData, (Params));
        _execute(p, amounts[0] + feeAmounts[0], feeAmounts[0]);
    }

    /// @dev Split out of the callback for the stack limit: the callback plus the
    ///      settlement locals and the eight-argument log was stack-too-deep.
    function _execute(Params memory p, uint256 owed, uint256 flashFee) private {
        _approve(p.debtAsset, address(pool), p.debtToCover);

        // Aave caps `debtToCover` at what the close factor allows instead of
        // reverting, so both balances are measured: the debt move reports what
        // was really covered, the collateral move is what this liquidation seized.
        (uint256 covered, uint256 seized) = _liquidateAndMeasure(p);

        // A capped repay leaves part of the approval unused; the Pool is trusted,
        // but an allowance that outlives the call is state nobody needs.
        _approve(p.debtAsset, address(pool), 0);

        uint256 required = owed + _profitFloor(p.collateralAsset, p.debtAsset, seized);
        _swapCollateral(p, seized, required);

        uint256 balance = IERC20Like(p.debtAsset).balanceOf(address(this));
        if (balance < required) revert NotProfitable(balance, required);

        _transfer(p.debtAsset, address(vault), owed);

        uint256 profit = balance - owed;
        if (profit > 0) _transfer(p.debtAsset, owner, profit);

        emit Liquidated(p.user, p.debtAsset, p.collateralAsset, covered, seized, flashFee, profit);
    }

    /// @dev Price of the seized collateral in the debt asset, times `minProfitBps`.
    ///      Rounding down is deliberate: the floor must never be higher than the
    ///      value it is derived from, or a correct swap could revert on dust.
    function _profitFloor(address collateralAsset, address debtAsset, uint256 seized) private view returns (uint256) {
        uint256 bps = minProfitBps;
        if (bps == 0 || seized == 0) return 0;

        uint256 collateralPrice = oracle.getAssetPrice(collateralAsset);
        uint256 debtPrice = oracle.getAssetPrice(debtAsset);
        if (collateralPrice == 0 || debtPrice == 0) revert BadPrice();

        uint256 value = (seized * collateralPrice) / (10 ** _decimals(collateralAsset));
        return (((value * bps) / 10_000) * (10 ** _decimals(debtAsset))) / debtPrice;
    }

    /// @dev Swaps exactly what this liquidation seized, not the contract's whole
    ///      balance. Swapping the balance let anyone grief every liquidation of a
    ///      collateral asset for the price of one dust transfer: the extra input
    ///      would push the swap past `amountOutMinimum` and revert, at no cost to
    ///      them because the dust stayed in the contract. Sweeping only the delta
    ///      leaves stray tokens for `rescueToken` instead.
    function _swapCollateral(Params memory p, uint256 amountIn, uint256 amountOutMinimum) private {
        if (amountIn == 0) return;

        // Checked here as well as at the front door: this is the call the deadline
        // exists for, and the router enforces the same value inside `multicall`.
        if (block.timestamp > p.deadline) revert DeadlineExpired();

        _approve(p.collateralAsset, address(router), amountIn);
        bytes[] memory calls = new bytes[](1);
        calls[0] = abi.encodeCall(
            ISwapRouter02.exactInput,
            (ISwapRouter02.ExactInputParams({
                path: p.swapPath,
                recipient: address(this),
                amountIn: amountIn,
                amountOutMinimum: amountOutMinimum
            }))
        );
        router.multicall(p.deadline, calls);

        // SwapRouter02 pulls exactly `amountIn`, so this is normally zero already.
        // A route that pulls less would otherwise leave a live allowance to the
        // router behind: same rule as the Pool approval above, and the only place
        // the contract hands a spender a balance it does not spend in full.
        _approve(p.collateralAsset, address(router), 0);
    }

    /// @dev Both sides measured as deltas. The collateral delta is what the floor
    ///      is priced from, so dust sent to this contract cannot raise the bar a
    ///      legitimate liquidation has to clear.
    function _liquidateAndMeasure(Params memory p) private returns (uint256 covered, uint256 seized) {
        uint256 debtBefore = IERC20Like(p.debtAsset).balanceOf(address(this));
        uint256 collateralBefore = IERC20Like(p.collateralAsset).balanceOf(address(this));

        pool.liquidationCall(p.collateralAsset, p.debtAsset, p.user, p.debtToCover, false);

        covered = _decrease(debtBefore, IERC20Like(p.debtAsset).balanceOf(address(this)));
        seized = _increase(collateralBefore, IERC20Like(p.collateralAsset).balanceOf(address(this)));
    }

    /// @dev The debt side falls: the Pool pulls the repaid amount out.
    function _decrease(uint256 before, uint256 afterBalance) private pure returns (uint256) {
        return before > afterBalance ? before - afterBalance : 0;
    }

    /// @dev The collateral side rises: the Pool hands the seized underlying in.
    function _increase(uint256 before, uint256 afterBalance) private pure returns (uint256) {
        return afterBalance > before ? afterBalance - before : 0;
    }

    function _decimals(address token) private view returns (uint256) {
        (bool ok, bytes memory data) = token.staticcall(abi.encodeWithSelector(IERC20Like.decimals.selector));
        if (!ok || data.length < 32) revert BadDecimals();
        uint256 value = abi.decode(data, (uint256));
        if (value > 36) revert BadDecimals();
        return value;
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
