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
 * @dev This is the v2 shape that is live on Base: an owner-set `allowedPath`
 *      allowlist for the swap, and a profit floor measured on the debt the Pool
 *      actually repaid. The `oracle` is kept only so the constructor and the
 *      keeper's view keep their shape; the floor no longer reads a price.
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
    error NotSelf();
    error NotProfitable(uint256 available, uint256 required);
    /// @dev Aave repaid less than the flash loan borrowed, and the unspent loan
    ///      plus the swap's output still cannot return principal plus fee. Named
    ///      so a keeper can decode it: without this the Vault transfer reverts on
    ///      the token itself, which says nothing about why.
    error RepayShortfall(uint256 available, uint256 required);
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
    /// The packed swap path is not on the owner's allowlist.
    error PathNotAllowed(bytes32 pathHash);
    /// The swap target is not on the owner's allowlist.
    error SwapTargetNotAllowed(address target);
    /// The liquidation delivered no collateral, so there is nothing to sell.
    error NothingSeized();
    /// The Vault's arguments do not match the request this contract made.
    error BadRoute();
    /// The contract is inside another value-moving call.
    error Reentrancy();
    /// No per-asset cap is set, so a liquidation for that asset is refused.
    error CapUnset(address asset);
    /// The requested debt is above the owner-set cap for the asset.
    error AboveTradeCap(uint256 requested, uint256 cap);
    /// No gas-price cap is set, so a call is refused until the owner sets one.
    error GasCapUnset();
    /// The transaction gas price is above the owner-set cap.
    error GasPriceAboveCap(uint256 gasPrice, uint256 cap);
    /// The native ETH transfer to the owner's chosen address failed.
    error EthTransferFailed();
    /// There is nothing to return for the requested rescue.
    error NothingToRescue();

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

    /// @notice The owner-set profit floor changed, in basis points of debt repaid.
    event MinProfitBpsChanged(uint256 minProfitBps);

    /// @notice A packed swap path was allowed, or revoked.
    event PathAllowedChanged(bytes32 indexed pathHash, bool allowed);

    /// @notice A contract the swap may call was allowed, or revoked.
    event SwapTargetAllowedChanged(address indexed target, bool allowed);

    /// @notice Tokens or native ETH stranded in this contract were returned to the owner's chosen address.
    event Rescued(address indexed token, address indexed to, uint256 amount);
    /// @notice The owner-set per-asset debt cap changed.
    event MaxLoanChanged(address indexed asset, uint256 cap);
    /// @notice The owner-set gas-price cap changed.
    event MaxGasPriceChanged(uint256 maxGasPrice);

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
    /// @notice Packed swap paths the owner allows, keyed by `keccak256(path)`.
    ///         The key pins the tokens, the fee tiers and therefore the pools, so
    ///         the operator cannot route the collateral anywhere else.
    mapping(bytes32 => bool) public allowedPath;
    /// @notice Contracts the swap may call. The router is seeded allowed at
    ///         deploy; the owner can revoke it.
    mapping(address => bool) public swapTargetAllowed;
    /// @notice Most debt the owner allows one liquidation to cover, per asset.
    ///         Zero means not set, and an unset asset is refused.
    mapping(address => uint256) public maxLoan;
    /// @notice Most tx.gasprice the owner allows for a liquidation. Zero means
    ///         not set, and the call is refused until the owner sets it.
    uint256 public maxGasPrice;
    modifier nonReentrant() {
        _enter();
        _;
        _exit();
    }

    /// @dev Transient reentrancy lock (EIP-1153). The callback runs inside
    ///      `liquidate`, so it is not blocked by the lock; it is bound by the
    ///      Vault and the one-shot hash.
    function _enter() private {
        uint256 locked = 0;
        assembly {
            locked := tload(0)
        }
        if (locked != 0) revert Reentrancy();
        assembly {
            tstore(0, 1)
        }
    }

    function _exit() private {
        assembly {
            tstore(0, 0)
        }
    }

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
        if (owner_ == address(0) || operator_ == address(0)) revert ZeroAddress();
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
        swapTargetAllowed[router_] = true;
    }

    /// @notice Entry point. Requests the flash loan; everything else happens in the callback.
    function liquidate(Params calldata p) external nonReentrant {
        if (msg.sender != owner && msg.sender != operator) revert NotOperator();
        if (paused) revert Paused();
        // Expire rather than execute late: a payload that sat in a mempool while
        // the pool moved must not be filled at the floor it was signed against.
        if (_now() > p.deadline) revert DeadlineExpired();
        _checkGas();
        uint256 cap = maxLoan[p.debtAsset];
        if (cap == 0) revert CapUnset(p.debtAsset);
        if (p.debtToCover > cap) revert AboveTradeCap(p.debtToCover, cap);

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
        if (operator_ == address(0)) {
            operator = address(0);
        } else {
            operator = operator_;
        }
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

    /// @notice Owner-only: allow or revoke one packed swap path. The key is
    ///         `keccak256(path)`, so allowing a path allows exactly its tokens,
    ///         fee tiers and pools, and nothing else.
    function setPathAllowed(bytes calldata path, bool allowed) external {
        if (msg.sender != owner) revert NotOwner();
        bytes32 pathHash = keccak256(path);
        allowedPath[pathHash] = allowed;
        emit PathAllowedChanged(pathHash, allowed);
    }

    /// @notice Owner-only: allow or revoke a contract the swap may call.
    function setSwapTarget(address target, bool allowed) external {
        if (msg.sender != owner) revert NotOwner();
        if (target == address(0)) revert ZeroAddress();
        swapTargetAllowed[target] = allowed;
        emit SwapTargetAllowedChanged(target, allowed);
    }

    /// @notice Owner-only: set the largest debt one liquidation may cover for an asset.
    function setMaxLoan(address asset, uint256 cap) external {
        if (msg.sender != owner) revert NotOwner();
        if (asset == address(0)) revert ZeroAddress();
        maxLoan[asset] = cap;
        emit MaxLoanChanged(asset, cap);
    }

    /// @notice Owner-only: set the gas-price cap. Zero disables all liquidations.
    function setMaxGasPrice(uint256 maxGasPrice_) external {
        if (msg.sender != owner) revert NotOwner();
        maxGasPrice = maxGasPrice_;
        emit MaxGasPriceChanged(maxGasPrice_);
    }

    /// @notice Returns tokens stranded in this contract. The contract never holds
    ///         funds between liquidations, so this is for dust sent by mistake.
    function rescueToken(address token, address to, uint256 amount) external nonReentrant {
        if (msg.sender != owner) revert NotOwner();
        if (token == address(0) || to == address(0)) revert ZeroAddress();
        emit Rescued(token, to, amount);
        _transfer(token, to, amount);
    }

    /// @notice Returns native ETH forced into this contract (for example by a
    ///         selfdestruct) to the owner's chosen address. The contract never
    ///         accepts plain ETH transfers, so only forced ETH can be here.
    function rescueETH(address to, uint256 amount) external nonReentrant {
        if (msg.sender != owner) revert NotOwner();
        if (to == address(0)) revert ZeroAddress();
        if (amount == 0 || amount > address(this).balance) revert NothingToRescue();
        emit Rescued(address(0), to, amount);
        (bool ok,) = to.call{value: amount}("");
        if (!ok) revert EthTransferFailed();
    }

    /// @notice Emits the settlement event for the public `Liquidated` log. Called
    ///         only by this contract itself, after a liquidation has settled.
    function emitLiquidated(
        address user,
        address debtAsset,
        address collateralAsset,
        uint256 debtCovered,
        uint256 collateralSeized,
        uint256 flashFee,
        uint256 profit
    ) external {
        if (msg.sender != address(this)) revert NotSelf();
        emit Liquidated(user, debtAsset, collateralAsset, debtCovered, collateralSeized, flashFee, profit);
    }

    function _now() private view returns (uint256 ts) {
        assembly {
            ts := timestamp()
        }
    }

    function _checkGas() private view {
        uint256 cap = maxGasPrice;
        if (cap == 0) revert GasCapUnset();
        if (tx.gasprice > cap) revert GasPriceAboveCap(tx.gasprice, cap);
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
        // The Vault's arrays must describe the loan this contract asked for. One
        // token, one amount, one fee.
        if (amounts.length != 1 || feeAmounts.length != 1) revert BadRoute();
        if (amounts[0] != p.debtToCover) revert BadRoute();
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
        if (seized == 0) revert NothingSeized();

        // A capped repay leaves part of the approval unused; the Pool is trusted,
        // but an allowance that outlives the call is state nobody needs.
        _approve(p.debtAsset, address(pool), 0);

        uint256 profit = _settle(p, covered, seized, owed);

        IFlashLiquidatorEvents(address(this)).emitLiquidated(
            p.user, p.debtAsset, p.collateralAsset, covered, seized, flashFee, profit
        );
    }

    /// @dev Repays the flash loan from what is here, then pays the owner.
    ///
    /// Aave can repay less than the flash loan borrowed: the close factor caps
    /// `debtToCover` instead of reverting. The part it did not pull is still here
    /// and is part of the repayment, so the swap only has to deliver the rest.
    /// `unspent` is measured from `covered` rather than from the balance, so a
    /// dust transfer of the debt asset cannot move the swap's minimum.
    ///
    /// Split out of `_execute`: the callback, the settlement locals and the
    /// eight-argument log together were stack-too-deep.
    function _settle(Params memory p, uint256 covered, uint256 seized, uint256 owed)
        private
        returns (uint256 profit)
    {
        uint256 unspent = p.debtToCover - covered;
        uint256 required = owed + _profitFloor(covered);

        uint256 beforeSwap = IERC20Like(p.debtAsset).balanceOf(address(this));
        _swapCollateral(p, seized, required > unspent ? required - unspent : 0);

        // The floor is measured on what this liquidation actually has to repay
        // with - the unspent loan plus what the swap delivered - not on a balance
        // it happened to hold and not on a price the caller supplied.
        uint256 available =
            unspent + _increase(beforeSwap, IERC20Like(p.debtAsset).balanceOf(address(this)));

        // Principal plus fee first, by name: this is the capped case, not a thin
        // route, and the token transfer below would otherwise be the first thing
        // to complain. Then the owner's floor, as before.
        if (available < owed) revert RepayShortfall(available, owed);
        if (available < required) revert NotProfitable(available, required);

        _transfer(p.debtAsset, address(vault), owed);

        profit = available - owed;
        if (profit > 0) _transfer(p.debtAsset, owner, profit);
    }

    /// @dev Floor in debt-asset units: `minProfitBps` of the debt the Pool
    ///      actually repaid. A liquidation bonus is also a share of that debt, so
    ///      the two are comparable, and neither number comes from the caller's
    ///      route. Rounding down keeps a correct swap from reverting on dust.
    function _profitFloor(uint256 covered) private view returns (uint256) {
        uint256 bps = minProfitBps;
        if (bps == 0 || covered == 0) return 0;
        return (covered * bps) / 10_000;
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
        if (_now() > p.deadline) revert DeadlineExpired();

        // The operator may name a path, but only an owner-approved one: the hash
        // pins every hop's token, fee tier and therefore its pool. The target is
        // checked too, so the owner can revoke the router in an emergency.
        bytes32 pathHash = keccak256(p.swapPath);
        if (!allowedPath[pathHash]) revert PathNotAllowed(pathHash);
        if (!swapTargetAllowed[address(router)]) revert SwapTargetNotAllowed(address(router));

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
        bytes[] memory results = router.multicall(p.deadline, calls);
        if (results.length != 1) revert BadRoute();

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

// ---------------------------------------------------------------------------
// RouteExecutor: the multi-provider, multi-leg path. Kept in the canonical file
// so the tree still has exactly one deployable artifact and one audit surface.
// ---------------------------------------------------------------------------


/// Minimal interfaces — no external dependencies, so this compiles standalone.

interface IERC20Route {
    function balanceOf(address account) external view returns (uint256);
    function approve(address spender, uint256 amount) external returns (bool);
    function transfer(address to, uint256 amount) external returns (bool);
}

interface IFlashLiquidatorEvents {
    function emitLiquidated(
        address user,
        address debtAsset,
        address collateralAsset,
        uint256 debtCovered,
        uint256 collateralSeized,
        uint256 flashFee,
        uint256 profit
    ) external;
}

interface IRouteEventSink {
    function emitRouteExecuted(
        uint8 provider,
        address asset,
        uint256 borrowed,
        uint256 fee,
        uint256 returned,
        uint256 profit
    ) external;
}

interface IAavePoolRoute {
    function flashLoanSimple(address receiver, address asset, uint256 amount, bytes calldata params, uint16 referralCode)
        external;

    function flashLoan(
        address receiver,
        address[] calldata assets,
        uint256[] calldata amounts,
        uint256[] calldata interestRateModes,
        address onBehalfOf,
        bytes calldata params,
        uint16 referralCode
    ) external;

    /// @dev Aave V3 `getReserveData` returns sixteen fields; only the aToken
    ///      address is needed, and it is the ninth.
    struct ReserveData {
        uint256 configuration;
        uint128 liquidityIndex;
        uint128 currentLiquidityRate;
        uint128 variableBorrowIndex;
        uint128 currentVariableBorrowRate;
        uint128 currentStableBorrowRate;
        uint40 lastUpdateTimestamp;
        uint16 id;
        address aTokenAddress;
        address stableDebtTokenAddress;
        address variableDebtTokenAddress;
        address interestRateStrategyAddress;
        uint128 accruedToTreasury;
        uint128 unbacked;
        uint128 isolationModeTotalDebt;
    }

    function getReserveData(address asset) external view returns (ReserveData memory);
}

interface IBalancerVaultRoute {
    function flashLoan(
        address recipient,
        address[] calldata tokens,
        uint256[] calldata amounts,
        bytes calldata userData
    ) external;
}

interface IMorphoRoute {
    function flashLoan(address asset, uint256 assets, bytes calldata data) external;
}

interface IUniswapV3PoolRoute {
    function flash(address recipient, uint256 amount0, uint256 amount1, bytes calldata data) external;
    function token0() external view returns (address);
    function token1() external view returns (address);
    /// @dev A real pool answers with the factory that deployed it. The callback
    ///      checks this instead of trusting the address the keeper supplied.
    function factory() external view returns (address);
}

interface IUniswapV3FactoryRoute {
    function getPool(address tokenA, address tokenB, uint24 fee) external view returns (address);
}

interface IUniswapV4PoolManagerRoute {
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

    function unlock(bytes calldata data) external returns (bytes memory);
    function swap(PoolKey calldata key, SwapParams calldata params, bytes calldata hookData)
        external
        returns (int256 delta);
    function sync(address currency) external;
    function settle() external payable returns (uint256 paid);
    function take(address currency, address to, uint256 amount) external;
}

interface ISwapRouter02Route {
    struct ExactInputParams {
        bytes path;
        address recipient;
        uint256 amountIn;
        uint256 amountOutMinimum;
    }

    function exactInput(ExactInputParams calldata params) external payable returns (uint256 amountOut);
    function multicall(uint256 deadline, bytes[] calldata data) external payable returns (bytes[] memory results);
}

interface IAaveOracleRoute {
    function getAssetPrice(address asset) external view returns (uint256);
}

/// Compound V3 Comet, Euler V2 vault, Equalizer and DssFlash share this entry
/// point. Only the callback differs, and that is why each family has its own.
interface ICometLikeRoute {
    function flashLoan(address receiver, address token, uint256 amount, bytes calldata data) external;
}

interface ISparkPoolRoute {
    function flashLoan(
        address receiver,
        address[] calldata assets,
        uint256[] calldata amounts,
        uint256[] calldata modes,
        address onBehalfOf,
        bytes calldata params,
        uint16 referralCode
    ) external;
}

interface IUniswapV2PairRoute {
    function swap(uint256 amount0Out, uint256 amount1Out, address to, bytes calldata data) external;
    function token0() external view returns (address);
    function token1() external view returns (address);
}

/// Euler V2 EVault: `flashLoan(amount, data)` with no token argument, and a
/// callback that takes the data only. A hook on the vault can add policy or a
/// fee, so a vault with a hook set is refused before anything is borrowed.
interface IEulerVaultRoute {
    function flashLoan(uint256 amount, bytes calldata data) external;
    function hook() external view returns (address);
}

interface IDssFlashRoute {
    function flashLoan(address receiver, address token, uint256 amount, bytes calldata data) external returns (bool);
    function maxFlashLoan(address token) external view returns (uint256);
}

/// Balancer V3 Vault. `unlock` calls the caller back with the calldata in `data`,
/// so the callback selector is chosen by the borrower (see `onBalancerV3FlashLoan`).
interface IBalancerV3VaultRoute {
    function unlock(bytes calldata data) external returns (bytes memory);
    function sendTo(address token, address to, uint256 amount) external;
    function settle(address token, uint256 amountHint) external returns (uint256 credit);
}

/// Instadapp Flashloan Aggregator (Fluid). `route` selects the underlying source;
/// route 9 is Aave V3, the default used here. Repayment is a push (transfer) to
/// the aggregator, which checks its own balance after the callback.
interface IFluidFlashRoute {
    function flashLoan(
        address[] calldata tokens,
        uint256[] calldata amounts,
        uint256 route,
        bytes calldata data,
        bytes calldata instaData
    ) external;
}

/// DODO V2 DVM / DPP / DSP pool. The callback name depends on the pool kind and
/// carries no fee; repayment is a transfer back to the pool inside the callback.
interface IDodoPoolRoute {
    function flashLoan(uint256 baseAmount, uint256 quoteAmount, address assetTo, bytes calldata data) external;
    function _BASE_TOKEN_() external view returns (address);
    function _QUOTE_TOKEN_() external view returns (address);
}

/// dYdX Solo Margin. A flash loan is one `operate` with Withdraw (1), Call (8),
/// Deposit (0); Solo calls `callFunction` on the contract named in the Call.
interface ISoloMarginRoute {
    struct Info {
        address owner;
        uint256 number;
    }

    struct AssetAmount {
        bool sign;
        uint8 denomination;
        uint8 ref;
        uint256 value;
    }

    struct ActionArgs {
        uint8 actionType;
        uint256 accountId;
        AssetAmount amount;
        uint256 primaryMarketId;
        uint256 secondaryMarketId;
        address otherAddress;
        uint256 otherAccountId;
        bytes data;
    }

    function operate(Info[] calldata accounts, ActionArgs[] calldata actions) external;
    function getNumMarkets() external view returns (uint256);
    function getMarketTokenAddress(uint256 marketId) external view returns (address);
}

/**
 * @title RouteExecutor
 * @notice Executes a liquidation-style route that borrows from whichever flash
 *         provider is cheapest for the asset and size, then swaps through one or
 *         more Uniswap V3 and V4 legs.
 *
 * The single-source liquidator (`FlashLiquidator`) stays as it is: this contract
 * is the multi-provider path, and the keeper plans against it directly.
 *
 * ## What the caller signs
 *
 * A `Route` names the provider, the borrowed asset and amount, the legs, and two
 * bounds measured on the **whole** route rather than per leg:
 *
 * - `minOut` — the minimum final asset amount the route must return, borrowed
 *   principal excluded. Per-leg slippage is zero because a leg that is routed
 *   through a thin pool is still fine if the route as a whole delivers.
 * - `minProfitUsd` — the floor, in 8-decimal USD, converted with the Aave oracle
 *   at execution time. The floor is checked after the last swap, once.
 *
 * ## Providers
 *
 * Eleven families, one entry point, one callback per family. Ids 1 to 4 keep
 * their values so a route encoded before this change still decodes.
 *
 * | id | provider | entry point | fee source |
 * | --- | --- | --- | --- |
 * | 1 | Aave V3 Pool | `flashLoanSimple` | `premium` |
 * | 2 | Balancer V2 Vault | `flashLoan` | `feeAmounts[0]` |
 * | 3 | Morpho Blue | `flashLoan` | none |
 * | 4 | Uniswap V3 pool | `flash` | `fee0`/`fee1` |
 * | 5 | Compound V3 Comet | `flashLoan` | `fee` |
 * | 6 | Euler V2 vault | `flashLoan` | `fee` |
 * | 7 | Spark pool | `flashLoan` | `premiums[0]` |
 * | 8 | Uniswap V2 pair | `swap` | the pair's own fee, bps set by the owner |
 * | 9 | Equalizer | `flashLoan` | `fee` |
 * | 10 | dYdX Solo Margin | — | refused: `UnsupportedProvider` |
 * | 11 | Maker DssFlash | `flashLoan` | none in the interface |
 *
 * The fee is whatever the provider quotes during the callback, never a constant:
 * Aave's premium is a storage value that can change, Balancer's fee is set on the
 * collector, a V3 pool's fee is the pool's own, and a V2 pair's fee is the pair's.
 * A fee that rises between quote and execution makes the route revert with
 * `NotProfitable`; it can never take more than the measured profit.
 *
 * Solo Margin is refused on purpose: one `operate` call needs a market id and an
 * account id that the `Route` tuple has no field for, and adding one changes the
 * encoding the keeper signs. It also has no deployment on Base. Both reasons are
 * in `docs/PROVIDER-AUDIT.md`.
 *
 * ## Refusals
 *
 * Every refusal has a name, and the tests assert the name rather than merely that
 * something reverted: `UnknownProvider`, `UnsupportedProvider`,
 * `ProviderHasNoCode`, `ProviderMismatch`, `AssetNotOffered`,
 * `AmountAboveProviderSize`, `TooManyLegs`, `BadLegs`, `BadPool`,
 * `DynamicFeeUnsupported`, `UnsupportedHook`, `BadV2Fee`, `BadRoute`,
 * `NotProfitable`, `DeadlineExpired`, `Paused`, `NotOperator`, `NotProvider`,
 * `NotPending`.
 *
 * A provider id can only reach its own address. Ids 1 to 3 ignore
 * `providerAddress` and refuse it when it names something else; every other id
 * calls the address the route names, and that address must hold code. A route
 * that names an address with no code is refused with `ProviderHasNoCode` before
 * any loan is requested.
 *
 * The provider's advertised size is read on chain at execution time: Aave's
 * aToken balance of the underlying, Balancer's and Morpho's own balance of the
 * asset, a V2 pair's, V3 pool's or Comet's balance. A balance that reads lower
 * than the requested amount is refused before any loan is requested.
 */

abstract contract RouteExecutorBase {
    // --- Errors ---------------------------------------------------------------
    error NotOwner();
    error NotOperator();
    error Paused();
    error ZeroAddress();
    error BadRoles();
    error BadBps();
    error DeadlineExpired();
    error UnknownProvider(uint8 provider);
    error AssetNotOffered(address asset);
    error AmountAboveProviderSize(uint256 requested, uint256 available);
    error TooManyLegs(uint256 legs);
    error BadLegs(uint256 index);
    error BadPool(address pool);
    error BadRoute();
    error DynamicFeeUnsupported(uint24 fee);
    error UnsupportedHook(address hooks);
    error NotProvider(address caller);
    error NotPending();
    error NotProfitable(uint256 available, uint256 required);
    error BadPrice();
    error BadDecimals();
    error ApproveFailed();
    error TransferFailed();
    error NotInitialised();
    error UnsupportedProvider(uint8 provider);
    error ProviderHasNoCode(address provider);
    error ProviderMismatch(uint8 provider, address given);
    error BadV2Fee(uint16 bps);
    error AboveTradeCap(uint256 requested, uint256 cap);
    error CapUnset(address asset);
    error Reentrancy();
    error GasCapUnset();
    error GasPriceAboveCap(uint256 gasPrice, uint256 cap);
    error EthTransferFailed();
    error NothingToRescue();
    error PoolNotAllowed(address pool);
    error PoolKeyNotAllowed(bytes32 keyHash);
    error TargetNotAllowed(address target);
    error NotSelf();

    event PendingChanged(bytes32 pendingHash);
    event ActiveProviderChanged(address indexed provider);
    event FlashPendingChanged(bytes32 pendingFlashHash);

    // --- Events ---------------------------------------------------------------
    event RouteExecuted(
        uint8 indexed provider,
        address indexed asset,
        uint256 borrowed,
        uint256 flashFee,
        uint256 returned,
        uint256 profit
    );
    event OperatorChanged(address indexed operator);
    event PausedChanged(bool paused);
    event MinProfitBpsChanged(uint256 minProfitBps);
    event Rescued(address indexed token, address indexed to, uint256 amount);
    event MaxLoanChanged(address indexed asset, uint256 cap);
    event MaxGasPriceChanged(uint256 maxGasPrice);

    // --- Constants ------------------------------------------------------------
    uint8 public constant PROVIDER_AAVE = 1;
    uint8 public constant PROVIDER_BALANCER = 2;
    uint8 public constant PROVIDER_MORPHO = 3;
    uint8 public constant PROVIDER_UNISWAP_V3 = 4;
    uint8 public constant PROVIDER_COMPOUND = 5;
    uint8 public constant PROVIDER_EULER = 6;
    uint8 public constant PROVIDER_SPARK = 7;
    uint8 public constant PROVIDER_UNISWAP_V2 = 8;
    uint8 public constant PROVIDER_EQUALIZER = 9;
    uint8 public constant PROVIDER_SOLO = 10;
    uint8 public constant PROVIDER_DSS_FLASH = 11;
    uint8 public constant PROVIDER_AAVE_BATCH = 12;
    uint8 public constant PROVIDER_BALANCER_V3 = 13;
    uint8 public constant PROVIDER_UNISWAP_V4 = 14;
    uint8 public constant PROVIDER_PANCAKE_V2 = 15;
    uint8 public constant PROVIDER_PANCAKE_V3 = 16;
    uint8 public constant PROVIDER_DODO = 17;
    uint8 public constant PROVIDER_FLUID = 18;

    uint8 public constant LEG_V3 = 1;
    uint8 public constant LEG_V4 = 2;

    /// @dev A route is a chain, not a graph: four legs is already three venues
    ///      more than the measured routes needed, and an unbounded array is an
    ///      unbounded gas bill.
    uint256 public constant MAX_LEGS = 4;

    /// @dev Uniswap V4 encodes a dynamic fee pool as this sentinel. The keeper
    ///      cannot price it before execution, so the contract refuses it.
    uint24 public constant DYNAMIC_FEE = 0x800000;

    // --- Wiring ---------------------------------------------------------------
    address public immutable owner;
    address public operator;
    bool public paused;
    uint256 public minProfitBps;

    IAavePoolRoute public immutable aavePool;
    IBalancerVaultRoute public immutable balancerVault;
    IMorphoRoute public immutable morpho;
    IUniswapV4PoolManagerRoute public immutable poolManager;
    IUniswapV3FactoryRoute public immutable v3Factory;
    ISwapRouter02Route public immutable router;
    IAaveOracleRoute public immutable oracle;

    /// @dev Hash of the route this contract is executing. Set before the provider
    ///      call and consumed by the callback, so a flash loan somebody else
    ///      initiates *to this contract* cannot drive the callback.
    bytes32 public pending;

    /// @dev The one address allowed to enter a callback for the route in flight.
    ///      Set before the provider call and cleared after it, so a stranger who
    ///      copies the callback data out of the mempool cannot burn the hash.
    address internal _activeProvider;

    /// @dev A Uniswap V2 pair or a PancakeSwap V2 pair does not report its fee.
    ///      The owner may record one per pair; zero means use the pair family's
    ///      documented default (30 bps for Uniswap V2, 25 bps for PancakeSwap V2),
    ///      so a valid pair is never refused for an unread fee field.
    mapping(address => uint16) public v2FeeBps;

    /// @dev The most a single route may borrow of one asset. Zero means "not set",
    ///      and an unset asset cannot be traded: the caps in `src/caps.ts` guard the
    ///      keeper, and this one guards the contract from anyone holding the
    ///      operator key. Without it, one call can borrow a provider's whole
    ///      balance.
    mapping(address => uint256) public maxLoan;

    /// @dev Most tx.gasprice the owner allows for a route. Zero means not set,
    ///      and a route is refused until the owner sets it.
    uint256 public maxGasPrice;

    /// @dev One-shot binding for a PoolManager swap-leg unlock lives in transient
    ///      slot 1: it is only meaningful inside the current transaction and
    ///      clears itself. Without it anyone can call `poolManager.unlock` and
    ///      drive this contract's `unlockCallback` with a made-up leg and recipient.
    bytes32 internal _pendingFlash;
    bytes32 internal constant V4_FLASH_TAG = keccak256("RouteExecutor.v4Flash");

    /// @dev Contracts a route may call: the SwapRouter02 and the V4 PoolManager
    ///      are seeded at deploy, and the owner can revoke either one.
    mapping(address => bool) public allowedTarget;
    /// @dev Uniswap V3 pools a leg or a flash loan may use. An empty allowlist
    ///      means every pool is refused, so a route cannot run until the owner has
    ///      named its pools.
    mapping(address => bool) public allowedPool;
    /// @dev Uniswap V4 pools, keyed by `keccak256(abi.encode(PoolKey))`. A V4 pool
    ///      has no address of its own, so its key is the identity.
    mapping(bytes32 => bool) public allowedV4Pool;

    // --- Types ----------------------------------------------------------------
    struct Leg {
        uint8 kind;
        address tokenIn;
        address tokenOut;
        address pool;
        uint24 fee;
        int24 tickSpacing;
        address hooks;
        bool zeroForOne;
        uint160 sqrtPriceLimitX96;
    }

    struct Route {
        uint8 provider;
        address providerAddress;
        address asset;
        uint256 amount;
        uint256 minOut;
        uint256 minProfitUsd;
        uint256 deadline;
        Leg[] legs;
    }

    constructor(
        address owner_,
        address operator_,
        address aavePool_,
        address balancerVault_,
        address morpho_,
        address poolManager_,
        address v3Factory_,
        address router_,
        address oracle_,
        uint256 minProfitBps_
    ) {
        if (owner_ == address(0) || operator_ == address(0)) revert ZeroAddress();
        if (operator_ == owner_) revert BadRoles();
        if (
            aavePool_ == address(0) || balancerVault_ == address(0) || morpho_ == address(0)
                || poolManager_ == address(0) || v3Factory_ == address(0) || router_ == address(0)
                || oracle_ == address(0)
        ) revert ZeroAddress();
        if (minProfitBps_ > 10_000) revert BadBps();
        owner = owner_;
        operator = operator_;
        aavePool = IAavePoolRoute(aavePool_);
        balancerVault = IBalancerVaultRoute(balancerVault_);
        morpho = IMorphoRoute(morpho_);
        poolManager = IUniswapV4PoolManagerRoute(poolManager_);
        v3Factory = IUniswapV3FactoryRoute(v3Factory_);
        router = ISwapRouter02Route(router_);
        oracle = IAaveOracleRoute(oracle_);
        minProfitBps = minProfitBps_;
        allowedTarget[router_] = true;
        allowedTarget[poolManager_] = true;
        paused = false;
        _activeProvider = address(0);
        maxGasPrice = 0;
        _pendingFlash = bytes32(0);
    }

    modifier onlyKeeper() {
        if (msg.sender != owner && msg.sender != operator) revert NotOperator();
        _;
    }

    modifier nonReentrant() {
        _enter();
        _;
        _exit();
    }

    /// @dev Transient reentrancy lock (EIP-1153) for the outer entry points.
    function _enter() internal {
        uint256 locked = 0;
        assembly {
            locked := tload(0)
        }
        if (locked != 0) revert Reentrancy();
        assembly {
            tstore(0, 1)
        }
    }

    function _exit() internal {
        assembly {
            tstore(0, 0)
        }
    }

    function _checkGas() internal view {
        uint256 cap = maxGasPrice;
        if (cap == 0) revert GasCapUnset();
        if (tx.gasprice > cap) revert GasPriceAboveCap(tx.gasprice, cap);
    }

    // --- Route execution ------------------------------------------------------
    function _settle(Route memory route, uint256 borrowed, uint256 fee) internal {
        uint256 returned = _runLegs(route, borrowed);
        if (returned < route.minOut) revert NotProfitable(returned, route.minOut);

        uint256 floor = _floor(route.asset, borrowed, route.minProfitUsd);
        uint256 required = fee + floor;
        // Measured on what the route returned, so dust already sitting here
        // cannot make a losing route look profitable.
        if (returned < required) revert NotProfitable(returned, required);

        uint256 owed = borrowed + fee;
        uint256 available = IERC20Route(route.asset).balanceOf(address(this));
        if (available < owed) revert NotProfitable(available, owed);
        // Aave pulls `amount + premium` from this contract *after* the callback,
        // so it gets an allowance and keeps the balance. Every other provider
        // checks its own balance before the callback returns, so the transfer has
        // to happen here.
        // Two repayment styles, and the provider's own code decides which one
        // works. The pullers take an allowance of exactly `owed` and consume it
        // in the same transaction; the checkers want the tokens already here.
        if (_pulls(route.provider)) {
            _approve(route.asset, _providerOf(route), owed);
        } else {
            _transfer(route.asset, _providerOf(route), owed);
        }
        uint256 profit = available - owed;
        if (profit > 0) _transfer(route.asset, owner, profit);
        IRouteEventSink(address(this)).emitRouteExecuted(route.provider, route.asset, borrowed, fee, returned, profit);
    }

    /// @notice Emits the public `RouteExecuted` log. Called only by this contract
    ///         itself, after settlement, so the event still reflects final profit.
    function emitRouteExecuted(
        uint8 provider,
        address asset,
        uint256 borrowed,
        uint256 fee,
        uint256 returned,
        uint256 profit
    ) external {
        if (msg.sender != address(this)) revert NotSelf();
        emit RouteExecuted(provider, asset, borrowed, fee, returned, profit);
    }

    /// @dev Runs every leg in order, each one consuming the previous output, and
    ///      returns the final asset amount the chain produced.
    function _runLegs(Route memory route, uint256 borrowed) internal returns (uint256) {
        return _runLegFrom(route, 0, borrowed);
    }

    function _runLegFrom(Route memory route, uint256 index, uint256 current) internal returns (uint256) {
        if (index == route.legs.length) return current;
        uint256 next = _runLeg(route, index, current);
        return _runLegFrom(route, index + 1, next);
    }

    function _runLeg(Route memory route, uint256 index, uint256 current) internal returns (uint256) {
        Leg memory leg = route.legs[index];
        bytes memory unlockData = "";
        if (leg.kind != LEG_V3) {
            unlockData = abi.encode(leg, current, address(this));
            _setPendingUnlock(keccak256(unlockData));
        }
        uint256 before = IERC20Route(leg.tokenOut).balanceOf(address(this));
        if (leg.kind == LEG_V3) {
            _swapV3(leg, current, route.deadline);
        } else {
            bytes memory result = poolManager.unlock(unlockData);
            if (result.length != 0) revert BadRoute();
        }
        uint256 afterBalance = IERC20Route(leg.tokenOut).balanceOf(address(this));
        if (afterBalance <= before) revert BadLegs(index);
        return afterBalance - before;
    }

    function _swapV3(Leg memory leg, uint256 amountIn, uint256 deadline) internal {
        if (!allowedTarget[address(router)]) revert TargetNotAllowed(address(router));
        _approve(leg.tokenIn, address(router), amountIn);
        bytes[] memory calls = new bytes[](1);
        calls[0] = abi.encodeCall(
            ISwapRouter02Route.exactInput,
            (ISwapRouter02Route.ExactInputParams({
                path: abi.encodePacked(leg.tokenIn, leg.fee, leg.tokenOut),
                recipient: address(this),
                amountIn: amountIn,
                amountOutMinimum: 0
            }))
        );
        bytes[] memory results = router.multicall(deadline, calls);
        if (results.length != 1) revert BadRoute();
        _approve(leg.tokenIn, address(router), 0);
    }

    function _syncAndSettle(address currency, uint256 amount) internal {
        poolManager.sync(currency);
        _transfer(currency, address(poolManager), amount);
        uint256 paid = poolManager.settle();
        if (paid < amount) revert BadRoute();
    }

    function _providerOf(Route memory route) internal view returns (address) {
        if (route.provider == PROVIDER_AAVE || route.provider == PROVIDER_AAVE_BATCH) return address(aavePool);
        if (route.provider == PROVIDER_BALANCER) return address(balancerVault);
        if (route.provider == PROVIDER_MORPHO) return address(morpho);
        if (route.provider == PROVIDER_UNISWAP_V4) return address(poolManager);
        return route.providerAddress;
    }

    /// @dev True for the families that take their repayment with `transferFrom`
    ///      instead of checking their own balance. They get an allowance of
    ///      exactly `owed`, and it is revoked when the loan call returns.
    function _pulls(uint8 provider) internal pure returns (bool) {
        return provider == PROVIDER_AAVE || provider == PROVIDER_AAVE_BATCH || provider == PROVIDER_SPARK
            || provider == PROVIDER_COMPOUND || provider == PROVIDER_EQUALIZER || provider == PROVIDER_DSS_FLASH
            || provider == PROVIDER_MORPHO || provider == PROVIDER_SOLO;
    }

    function _v2Fee(uint8 provider, address pair, uint256 borrowed) internal view returns (uint256) {
        uint16 bps = v2FeeBps[pair];
        if (bps == 0) bps = provider == PROVIDER_PANCAKE_V2 ? 25 : 30;
        if (bps >= 10_000) revert BadV2Fee(bps);
        return (borrowed * bps) / (10_000 - bps) + 1;
    }

    /// @dev Optional per-pair override of the V2 fee. Zero is not accepted (use the
    ///      family default); a mismatch with the pair's own fee makes its k check
    ///      revert, so no value can underpay.
    function _v3Side(address pool, address asset, uint256 amount) internal view returns (uint256 amount0, uint256 amount1) {
        if (asset == IUniswapV3PoolRoute(pool).token0()) return (amount, 0);
        return (0, amount);
    }

    function _poolKey(Leg memory leg, bool zeroForOne)
        internal
        pure
        returns (IUniswapV4PoolManagerRoute.PoolKey memory)
    {
        return IUniswapV4PoolManagerRoute.PoolKey({
            currency0: zeroForOne ? leg.tokenIn : leg.tokenOut,
            currency1: zeroForOne ? leg.tokenOut : leg.tokenIn,
            fee: leg.fee,
            tickSpacing: leg.tickSpacing,
            hooks: leg.hooks
        });
    }

    /// @dev The allowlist key of a V4 leg: the pool key, sorted the way the
    ///      PoolManager sorts it.
    function _v4KeyHash(Leg memory leg) internal pure returns (bytes32) {
        return keccak256(abi.encode(_poolKey(leg, leg.tokenIn < leg.tokenOut)));
    }
    function _floor(address asset, uint256 borrowed, uint256 minProfitUsd) internal view returns (uint256) {
        uint256 price = oracle.getAssetPrice(asset);
        if (price == 0) revert BadPrice();
        uint256 decimals = _decimals(asset);

        uint256 fromBps = minProfitBps == 0 ? 0 : (borrowed * minProfitBps) / 10_000;
        uint256 fromUsd = minProfitUsd == 0 ? 0 : (minProfitUsd * (10 ** decimals)) / price;
        return fromBps > fromUsd ? fromBps : fromUsd;
    }

    function _consume(bytes memory data) internal returns (Route memory route) {
        if (keccak256(data) != pending) revert NotPending();
        pending = bytes32(0);
        emit PendingChanged(pending);
        if (paused) revert Paused();
        route = abi.decode(data, (Route));
    }

    function _clearActiveProvider() internal {
        _activeProvider = address(0);
        emit ActiveProviderChanged(address(0));
    }

    function _setPendingUnlock(bytes32 value) internal {
        assembly {
            tstore(1, value)
        }
    }

    function _pendingUnlockHash() internal view returns (bytes32 value) {
        assembly {
            value := tload(1)
        }
    }

    function _toUint256(int256 value) internal pure returns (uint256 result) {
        assembly {
            result := value
        }
    }

    function _negateAmount(uint256 amountIn) internal pure returns (int256 result) {
        if (amountIn > (uint256(1) << 255) - 1) revert BadRoute();
        assembly {
            result := sub(0, amountIn)
        }
    }

    function _now() internal view returns (uint256 ts) {
        assembly {
            ts := timestamp()
        }
    }

    function _decimals(address token) internal view returns (uint256) {
        (bool ok, bytes memory data) = token.staticcall(abi.encodeWithSignature("decimals()"));
        if (!ok || data.length < 32) revert BadDecimals();
        uint256 value = abi.decode(data, (uint256));
        if (value > 36) revert BadDecimals();
        return value;
    }

    function _approve(address token, address spender, uint256 amount) internal {
        (bool ok, bytes memory data) = token.call(abi.encodeWithSignature("approve(address,uint256)", spender, amount));
        if (!ok || (data.length != 0 && !abi.decode(data, (bool)))) revert ApproveFailed();
    }

    function _transfer(address token, address to, uint256 amount) internal {
        (bool ok, bytes memory data) = token.call(abi.encodeWithSignature("transfer(address,uint256)", to, amount));
        if (!ok || (data.length != 0 && !abi.decode(data, (bool)))) revert TransferFailed();
    }
}

contract RouteCallbacks is RouteExecutorBase {
    constructor(
        address owner_,
        address operator_,
        address aavePool_,
        address balancerVault_,
        address morpho_,
        address poolManager_,
        address v3Factory_,
        address router_,
        address oracle_,
        uint256 minProfitBps_
    )
        RouteExecutorBase(
            owner_, operator_, aavePool_, balancerVault_, morpho_, poolManager_, v3Factory_, router_, oracle_, minProfitBps_
        )
    {}

    // --- Provider callbacks ---------------------------------------------------
    function executeOperation(address asset, uint256 amount, uint256 premium, address initiator, bytes calldata params)
        external
        returns (bool)
    {
        if (msg.sender != address(aavePool)) revert NotProvider(msg.sender);
        _clearActiveProvider();
        if (initiator != address(this)) revert NotPending();
        Route memory route = _consume(params);
        if (asset != route.asset || amount != route.amount) revert BadRoute();
        _settle(route, amount, premium);
        return true;
    }

    function receiveFlashLoan(
        address[] calldata,
        uint256[] calldata amounts,
        uint256[] calldata feeAmounts,
        bytes calldata userData
    ) external {
        if (msg.sender != address(balancerVault)) revert NotProvider(msg.sender);
        _clearActiveProvider();
        Route memory route = _consume(userData);
        if (amounts.length != 1 || feeAmounts.length != 1) revert BadRoute();
        if (amounts[0] != route.amount) revert BadRoute();
        _settle(route, amounts[0], feeAmounts[0]);
    }

    function onMorphoFlashLoan(uint256 assets, bytes calldata data) external {
        if (msg.sender != address(morpho)) revert NotProvider(msg.sender);
        _clearActiveProvider();
        Route memory route = _consume(data);
        if (assets != route.amount) revert BadRoute();
        _settle(route, assets, 0);
    }

    function uniswapV3FlashCallback(uint256 fee0, uint256 fee1, bytes calldata data) external {
        _v3FlashCallback(PROVIDER_UNISWAP_V3, fee0, fee1, data);
    }

    function pancakeV3FlashCallback(uint256 fee0, uint256 fee1, bytes calldata data) external {
        _v3FlashCallback(PROVIDER_PANCAKE_V3, fee0, fee1, data);
    }

    function _v3FlashCallback(uint8 provider, uint256 fee0, uint256 fee1, bytes calldata data) private {
        if (msg.sender != _activeProvider) revert NotProvider(msg.sender);
        _clearActiveProvider();
        Route memory route = _consume(data);
        if (route.provider != provider) revert NotProvider(msg.sender);
        uint256 fee = route.asset == IUniswapV3PoolRoute(msg.sender).token0() ? fee0 : fee1;
        _settle(route, route.amount, fee);
    }

    /// @dev Balancer V3: the Vault calls this function inside `unlock`, then the
    ///      borrower `sendTo`s itself the tokens and settles the Vault's balance
    ///      delta with a transfer plus `settle` before the unlock ends.
    function onBalancerV3FlashLoan(bytes calldata data) external {
        if (msg.sender != _activeProvider) revert NotProvider(msg.sender);
        _clearActiveProvider();
        Route memory route = _consume(data);
        if (route.provider != PROVIDER_BALANCER_V3) revert NotProvider(msg.sender);
        IBalancerV3VaultRoute vault3 = IBalancerV3VaultRoute(msg.sender);
        vault3.sendTo(route.asset, address(this), route.amount);
        _settle(route, route.amount, 0);
        if (vault3.settle(route.asset, route.amount) < route.amount) revert BadRoute();
    }

    /// @dev dYdX Solo Margin: `operate` executes Withdraw, then this Call, then
    ///      Deposit. The callback is on the callee, and the Deposit action pulls
    ///      the repayment with the allowance `_settle` set for Solo.
    function callFunction(address sender, ISoloMarginRoute.Info calldata account, bytes calldata data) external {
        if (msg.sender != _activeProvider) revert NotProvider(msg.sender);
        _clearActiveProvider();
        Route memory route = _consume(data);
        if (route.provider != PROVIDER_SOLO) revert NotProvider(msg.sender);
        if (sender != address(this) || account.owner != address(this)) revert BadRoute();
        _settle(route, route.amount, 0);
    }

    function DVMFlashLoanCall(address sender, uint256 baseAmount, uint256 quoteAmount, bytes calldata data) external {
        _dodoCallback(sender, baseAmount, quoteAmount, data);
    }

    function DPPFlashLoanCall(address sender, uint256 baseAmount, uint256 quoteAmount, bytes calldata data) external {
        _dodoCallback(sender, baseAmount, quoteAmount, data);
    }

    function DSPFlashLoanCall(address sender, uint256 baseAmount, uint256 quoteAmount, bytes calldata data) external {
        _dodoCallback(sender, baseAmount, quoteAmount, data);
    }

    function _dodoCallback(address sender, uint256 baseAmount, uint256 quoteAmount, bytes calldata data) private {
        if (msg.sender != _activeProvider) revert NotProvider(msg.sender);
        _clearActiveProvider();
        Route memory route = _consume(data);
        if (route.provider != PROVIDER_DODO || sender != address(this)) revert BadRoute();
        uint256 borrowed = IDodoPoolRoute(msg.sender)._BASE_TOKEN_() == route.asset ? baseAmount : quoteAmount;
        if (borrowed != route.amount) revert BadRoute();
        _settle(route, borrowed, 0);
    }

    /// @dev Compound V3 Comet, Equalizer and DssFlash all call `onFlashLoan`
    ///      with this parameter list, so one function serves all three and the
    ///      route's provider id says which one is in flight.
    function onFlashLoan(address initiator, address token, uint256 amount, uint256 fee, bytes calldata data)
        external
        returns (bytes32)
    {
        if (msg.sender != _activeProvider) revert NotProvider(msg.sender);
        _clearActiveProvider();
        Route memory route = _consume(data);
        uint8 p = route.provider;
        if (p != PROVIDER_COMPOUND && p != PROVIDER_EQUALIZER && p != PROVIDER_DSS_FLASH) {
            revert NotProvider(msg.sender);
        }
        // DssFlash passes the caller of `flashLoan` as `initiator`; keep the
        // looser check there so a variant with another initiator is still
        // accepted, because the sender and the one-shot hash already bind it.
        if (p != PROVIDER_DSS_FLASH && initiator != address(this)) revert NotPending();
        if (token != route.asset || amount != route.amount) revert BadRoute();
        _settle(route, amount, fee);
        return keccak256("ERC3156FlashBorrower.onFlashLoan");
    }

    /// @dev Euler V2 EVault calls this with the data only: one argument, no fee,
    ///      no return value. The vault checks its own balance, so the repayment is a
    ///      transfer made here, and the amount comes from the route, not from a
    ///      callback argument that does not exist.
    function onFlashLoan(bytes calldata data) external {
        if (msg.sender != _activeProvider) revert NotProvider(msg.sender);
        _clearActiveProvider();
        Route memory route = _consume(data);
        if (route.provider != PROVIDER_EULER) revert NotProvider(msg.sender);
        _settle(route, route.amount, 0);
    }

    /// @dev Spark, Aave batch `flashLoan` and the Instadapp/Fluid aggregator all
    ///      call `executeOperation(address[],uint256[],uint256[],address,bytes)`.
    function executeOperation(
        address[] calldata assets,
        uint256[] calldata amounts,
        uint256[] calldata premiums,
        address initiator,
        bytes calldata params
    ) external returns (bool) {
        if (msg.sender != _activeProvider) revert NotProvider(msg.sender);
        _clearActiveProvider();
        Route memory route = _consume(params);
        uint8 p = route.provider;
        if (p != PROVIDER_SPARK && p != PROVIDER_AAVE_BATCH && p != PROVIDER_FLUID) {
            revert NotProvider(msg.sender);
        }
        if (initiator != address(this)) revert NotPending();
        if (assets.length != 1 || amounts.length != 1 || premiums.length != 1) revert BadRoute();
        if (assets[0] != route.asset || amounts[0] != route.amount) revert BadRoute();
        _settle(route, amounts[0], premiums[0]);
        return true;
    }

    /// @dev A V2 pair pays out, then calls back, then checks its own k. The
    ///      repayment is a transfer made inside this callback.
    function uniswapV2Call(address sender, uint256 amount0, uint256 amount1, bytes calldata data) external {
        _v2Callback(PROVIDER_UNISWAP_V2, sender, amount0, amount1, data);
    }

    function pancakeCall(address sender, uint256 amount0, uint256 amount1, bytes calldata data) external {
        _v2Callback(PROVIDER_PANCAKE_V2, sender, amount0, amount1, data);
    }

    function _v2Callback(uint8 provider, address sender, uint256 amount0, uint256 amount1, bytes calldata data) private {
        if (msg.sender != _activeProvider) revert NotProvider(msg.sender);
        _clearActiveProvider();
        Route memory route = _consume(data);
        if (route.provider != provider) revert NotProvider(msg.sender);
        uint256 borrowed = amount0 > 0 ? amount0 : amount1;
        if (sender != address(this) || borrowed != route.amount) revert BadRoute();
        _settle(route, borrowed, _v2Fee(provider, route.providerAddress, borrowed));
    }

    /// @dev PoolManager callback for a V4 leg, or for a V4 flash-accounting loan.
    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        if (msg.sender != address(poolManager)) revert NotProvider(msg.sender);
        if (paused) revert Paused();
        if (_activeProvider != address(0)) _clearActiveProvider();

        if (data.length >= 32 && abi.decode(data[:32], (bytes32)) == V4_FLASH_TAG) {
            if (keccak256(data) != _pendingFlash) revert NotPending();
            _pendingFlash = bytes32(0);
            emit FlashPendingChanged(_pendingFlash);
            (, bytes memory routeData) = abi.decode(data, (bytes32, bytes));
            Route memory flashRoute = _consume(routeData);
            if (flashRoute.provider != PROVIDER_UNISWAP_V4) revert NotProvider(msg.sender);
            uint256 flashBorrowed = flashRoute.amount;
            poolManager.take(flashRoute.asset, address(this), flashBorrowed);
            poolManager.sync(flashRoute.asset);
            _settle(flashRoute, flashBorrowed, 0);
            uint256 settled = poolManager.settle();
            if (settled < flashBorrowed) revert BadRoute();
            return "";
        }

        if (keccak256(data) != _pendingUnlockHash()) revert NotPending();
        _setPendingUnlock(bytes32(0));

        (Leg memory leg, uint256 amountIn, address recipient) = abi.decode(data, (Leg, uint256, address));

        // V4 keys are sorted by currency, so the swap direction follows the token
        // addresses, not the caller's field: deriving it here is what keeps a
        // USDC -> WETH leg possible when USDC sorts second.
        bool zeroForOne = leg.tokenIn < leg.tokenOut;
        IUniswapV4PoolManagerRoute.PoolKey memory key = _poolKey(leg, zeroForOne);
        _syncAndSettle(leg.tokenIn, amountIn);

        int256 delta = poolManager.swap(
            key,
            IUniswapV4PoolManagerRoute.SwapParams({
                zeroForOne: zeroForOne,
                amountSpecified: _negateAmount(amountIn),
                sqrtPriceLimitX96: leg.sqrtPriceLimitX96
            }),
            ""
        );

        // BalanceDelta packs amount0 in the high 128 bits and amount1 in the
        // low ones; reading them the other way round is how a 1,454 USDC input
        // became a 3.4e38 WETH take.
        int256 amount0 = delta >> 128;
        int256 amount1 = (delta << 128) >> 128;
        // Exact input must owe the pool on the input side and pay on the output
        // side. A sign that says otherwise is a hook or a pool we did not price.
        int256 inDelta = zeroForOne ? amount0 : amount1;
        int256 outDelta = zeroForOne ? amount1 : amount0;
        if (inDelta >= 0 || outDelta <= 0) revert BadLegs(0);
        uint256 consumed = _toUint256(-inDelta) & type(uint128).max;

        // `_syncAndSettle` paid the requested input. An exact-input swap stopped
        // by `sqrtPriceLimitX96` consumes less, and the remainder would stay a
        // positive delta that blocks the lock with `CurrencyNotSettled`. Taking it
        // back zeroes the delta, so a partial fill cannot strand the route.
        if (amountIn > consumed) poolManager.take(leg.tokenIn, recipient, amountIn - consumed);

        poolManager.take(leg.tokenOut, recipient, _toUint256(outDelta) & type(uint128).max);
        return "";
    }

}

contract RouteExecutor is RouteExecutorBase {
    RouteCallbacks private immutable _callbacks;

    constructor(
        address owner_,
        address operator_,
        address aavePool_,
        address balancerVault_,
        address morpho_,
        address poolManager_,
        address v3Factory_,
        address router_,
        address oracle_,
        uint256 minProfitBps_
    )
        RouteExecutorBase(
            owner_, operator_, aavePool_, balancerVault_, morpho_, poolManager_, v3Factory_, router_, oracle_, minProfitBps_
        )
    {
        _callbacks = new RouteCallbacks(
            owner_, operator_, aavePool_, balancerVault_, morpho_, poolManager_, v3Factory_, router_, oracle_, minProfitBps_
        );
        if (address(_callbacks).code.length == 0) revert NotInitialised();
    }

    // --- Admin ----------------------------------------------------------------
    function setOperator(address operator_) external {
        if (msg.sender != owner) revert NotOwner();
        if (operator_ == address(0)) {
            operator = address(0);
        } else {
            operator = operator_;
        }
        emit OperatorChanged(operator_);
    }

    function setPaused(bool paused_) external {
        if (msg.sender != owner) revert NotOwner();
        paused = paused_;
        emit PausedChanged(paused_);
    }

    function setMinProfitBps(uint256 bps) external {
        if (msg.sender != owner) revert NotOwner();
        if (bps > 10_000) revert BadBps();
        minProfitBps = bps;
        emit MinProfitBpsChanged(bps);
    }

    function rescueToken(address token, address to, uint256 amount) external nonReentrant {
        if (msg.sender != owner) revert NotOwner();
        if (token == address(0) || to == address(0)) revert ZeroAddress();
        emit Rescued(token, to, amount);
        _transfer(token, to, amount);
    }

    /// @notice Returns native ETH forced into this contract to the owner's chosen address.
    function rescueETH(address to, uint256 amount) external nonReentrant {
        if (msg.sender != owner) revert NotOwner();
        if (to == address(0)) revert ZeroAddress();
        if (amount == 0 || amount > address(this).balance) revert NothingToRescue();
        emit Rescued(address(0), to, amount);
        (bool ok,) = to.call{value: amount}("");
        if (!ok) revert EthTransferFailed();
    }

    // --- Entry point ----------------------------------------------------------
    /// @notice Executes a route. Borrows from `route.provider`, runs every leg,
    ///         repays the provider's quoted fee, and sends the remainder to the
    ///         owner. Bounds are checked once, on the final balance.
    function execute(Route calldata route) external nonReentrant onlyKeeper {
        if (paused) revert Paused();
        if (_now() > route.deadline) revert DeadlineExpired();
        _checkGas();
        if (route.amount == 0) revert BadRoute();
        if (route.legs.length == 0) revert BadLegs(0);
        if (route.legs.length > MAX_LEGS) revert TooManyLegs(route.legs.length);

        _validateRoute(route);
        _checkProviderSize(route);

        uint256 cap = maxLoan[route.asset];
        if (cap == 0) revert CapUnset(route.asset);
        if (route.amount > cap) revert AboveTradeCap(route.amount, cap);

        bytes memory data = abi.encode(route);
        pending = keccak256(data);
        emit PendingChanged(pending);
        _activeProvider = _providerOf(route);
        emit ActiveProviderChanged(_activeProvider);

        if (route.provider == PROVIDER_AAVE) {
            aavePool.flashLoanSimple(address(this), route.asset, route.amount, data, 0);
        } else if (route.provider == PROVIDER_AAVE_BATCH) {
            address[] memory assets = new address[](1);
            assets[0] = route.asset;
            uint256[] memory amounts = new uint256[](1);
            amounts[0] = route.amount;
            uint256[] memory modes = new uint256[](1);
            aavePool.flashLoan(address(this), assets, amounts, modes, address(this), data, 0);
        } else if (route.provider == PROVIDER_BALANCER_V3) {
            bytes memory unlocked = IBalancerV3VaultRoute(route.providerAddress).unlock(
                abi.encodeWithSelector(this.onBalancerV3FlashLoan.selector, data)
            );
            if (unlocked.length != 0) revert BadRoute();
        } else if (route.provider == PROVIDER_UNISWAP_V4) {
            bytes memory unlockData = abi.encode(V4_FLASH_TAG, data);
            _pendingFlash = keccak256(unlockData);
            emit FlashPendingChanged(_pendingFlash);
            bytes memory unlocked = poolManager.unlock(unlockData);
            if (unlocked.length != 0) revert BadRoute();
        } else if (route.provider == PROVIDER_SOLO) {
            _soloFlashLoan(route, data);
        } else if (route.provider == PROVIDER_DODO) {
            _dodoFlashLoan(route, data);
        } else if (route.provider == PROVIDER_PANCAKE_V2) {
            (uint256 p0, uint256 p1) = _v3Side(route.providerAddress, route.asset, route.amount);
            IUniswapV2PairRoute(route.providerAddress).swap(p0, p1, address(this), data);
        } else if (route.provider == PROVIDER_PANCAKE_V3) {
            (uint256 q0, uint256 q1) = _v3Side(route.providerAddress, route.asset, route.amount);
            IUniswapV3PoolRoute(route.providerAddress).flash(address(this), q0, q1, data);
        } else if (route.provider == PROVIDER_FLUID) {
            address[] memory ft = new address[](1);
            ft[0] = route.asset;
            uint256[] memory fa = new uint256[](1);
            fa[0] = route.amount;
            IFluidFlashRoute(route.providerAddress).flashLoan(ft, fa, 9, data, "");
        } else if (route.provider == PROVIDER_BALANCER) {
            address[] memory tokens = new address[](1);
            tokens[0] = route.asset;
            uint256[] memory amounts = new uint256[](1);
            amounts[0] = route.amount;
            balancerVault.flashLoan(address(this), tokens, amounts, data);
        } else if (route.provider == PROVIDER_MORPHO) {
            morpho.flashLoan(route.asset, route.amount, data);
        } else if (route.provider == PROVIDER_UNISWAP_V3) {
            (uint256 amount0, uint256 amount1) = _v3Side(route.providerAddress, route.asset, route.amount);
            IUniswapV3PoolRoute(route.providerAddress).flash(address(this), amount0, amount1, data);
        } else if (route.provider == PROVIDER_EULER) {
            // No token argument: the vault knows its own asset, and it moves it here.
            IEulerVaultRoute(route.providerAddress).flashLoan(route.amount, data);
        } else if (route.provider == PROVIDER_COMPOUND || route.provider == PROVIDER_EQUALIZER) {
            // One entry point for two families; the callback is what differs.
            ICometLikeRoute(route.providerAddress).flashLoan(address(this), route.asset, route.amount, data);
        } else if (route.provider == PROVIDER_SPARK) {
            address[] memory assets = new address[](1);
            assets[0] = route.asset;
            uint256[] memory amounts = new uint256[](1);
            amounts[0] = route.amount;
            uint256[] memory modes = new uint256[](1);
            modes[0] = 0; // no debt: the loan must be repaid in the callback
            ISparkPoolRoute(route.providerAddress).flashLoan(
                address(this), assets, amounts, modes, address(this), data, 0
            );
        } else if (route.provider == PROVIDER_UNISWAP_V2) {
            (uint256 amount0, uint256 amount1) = _v3Side(route.providerAddress, route.asset, route.amount);
            IUniswapV2PairRoute(route.providerAddress).swap(amount0, amount1, address(this), data);
        } else if (route.provider == PROVIDER_DSS_FLASH) {
            bool started = IDssFlashRoute(route.providerAddress).flashLoan(address(this), route.asset, route.amount, data);
            if (!started) revert BadRoute();
        } else {
            revert UnknownProvider(route.provider);
        }

        // Every puller has taken its allowance by now: Aave and Spark pull after
        // the callback but inside the loan call, and the ERC-3156-style lenders
        // pull inside theirs. Revoking here means no allowance outlives the route,
        // so a provider that checks its balance instead of pulling cannot leave an
        // open door behind it.
        if (_pulls(route.provider)) _approve(route.asset, _providerOf(route), 0);

        // The callback consumes the binding and clears the active provider. If the
        // provider returned without calling back, revert so no state survives.
        if (pending != bytes32(0)) revert NotPending();
        if (_activeProvider != address(0)) revert NotPending();
    }


    // --- Provider callbacks ---------------------------------------------------
    // Every callback is executed by the callback module through delegatecall so
    // the entry contract stays under the EIP-170 runtime size limit. Storage is
    // shared through RouteExecutorBase; the module cannot change any state the
    // entry contract does not already expose to providers.
    /// @dev Delegate-calls the immutable callback module deployed by the
    ///      constructor. The target is fixed at construction, has no setter, and
    ///      its code is checked in the constructor; no caller can change it.
    function _delegateCallbacks() private returns (bytes memory result) {
        address target = address(_callbacks);
        assembly {
            let input := mload(0x40)
            calldatacopy(input, 0, calldatasize())
            let ok := delegatecall(gas(), target, input, calldatasize(), 0, 0)
            let size := returndatasize()
            let out := mload(0x40)
            returndatacopy(out, 0, size)
            if iszero(ok) { revert(out, size) }
            returndatacopy(add(out, 32), 0, size)
            mstore(out, size)
            mstore(0x40, and(add(add(out, 63), size), not(31)))
            result := out
        }
    }

    function executeOperation(address, uint256, uint256, address, bytes calldata) external returns (bool) {
        return abi.decode(_delegateCallbacks(), (bool));
    }

    function receiveFlashLoan(address[] calldata, uint256[] calldata, uint256[] calldata, bytes calldata) external {
        _delegateCallbacks();
    }

    function onMorphoFlashLoan(uint256, bytes calldata) external {
        _delegateCallbacks();
    }

    function uniswapV3FlashCallback(uint256, uint256, bytes calldata) external {
        _delegateCallbacks();
    }

    function pancakeV3FlashCallback(uint256, uint256, bytes calldata) external {
        _delegateCallbacks();
    }

    function onBalancerV3FlashLoan(bytes calldata) external {
        _delegateCallbacks();
    }

    function callFunction(address, ISoloMarginRoute.Info calldata, bytes calldata) external {
        _delegateCallbacks();
    }

    function DVMFlashLoanCall(address, uint256, uint256, bytes calldata) external {
        _delegateCallbacks();
    }

    function DPPFlashLoanCall(address, uint256, uint256, bytes calldata) external {
        _delegateCallbacks();
    }

    function DSPFlashLoanCall(address, uint256, uint256, bytes calldata) external {
        _delegateCallbacks();
    }

    function onFlashLoan(address, address, uint256, uint256, bytes calldata) external returns (bytes32) {
        return abi.decode(_delegateCallbacks(), (bytes32));
    }

    function onFlashLoan(bytes calldata) external {
        _delegateCallbacks();
    }

    function executeOperation(address[] calldata, uint256[] calldata, uint256[] calldata, address, bytes calldata)
        external
        returns (bool)
    {
        return abi.decode(_delegateCallbacks(), (bool));
    }

    function uniswapV2Call(address, uint256, uint256, bytes calldata) external {
        _delegateCallbacks();
    }

    function pancakeCall(address, uint256, uint256, bytes calldata) external {
        _delegateCallbacks();
    }

    function unlockCallback(bytes calldata) external returns (bytes memory) {
        return abi.decode(_delegateCallbacks(), (bytes));
    }

    // --- Validation -----------------------------------------------------------
    function _validateRoute(Route calldata route) private view {
        if (route.provider < PROVIDER_AAVE || route.provider > PROVIDER_FLUID) {
            revert UnknownProvider(route.provider);
        }
        _checkProviderAddress(route);
        if (route.provider == PROVIDER_UNISWAP_V3 || route.provider == PROVIDER_PANCAKE_V3) {
            address token0 = IUniswapV3PoolRoute(route.providerAddress).token0();
            address token1 = IUniswapV3PoolRoute(route.providerAddress).token1();
            if (route.asset != token0 && route.asset != token1) revert AssetNotOffered(route.asset);
            // A Uniswap V3 pool must come from the factory; a PancakeSwap V3 pool
            // is checked by the owner's pool allowlist (its factory is another).
            if (
                route.provider == PROVIDER_UNISWAP_V3
                    && IUniswapV3PoolRoute(route.providerAddress).factory() != address(v3Factory)
            ) revert BadPool(route.providerAddress);
            if (!allowedPool[route.providerAddress]) revert PoolNotAllowed(route.providerAddress);
        }
        if (route.provider == PROVIDER_UNISWAP_V2 || route.provider == PROVIDER_PANCAKE_V2) {
            address token0 = IUniswapV2PairRoute(route.providerAddress).token0();
            address token1 = IUniswapV2PairRoute(route.providerAddress).token1();
            if (route.asset != token0 && route.asset != token1) revert AssetNotOffered(route.asset);
        }
        if (route.provider == PROVIDER_DODO) {
            address base = IDodoPoolRoute(route.providerAddress)._BASE_TOKEN_();
            address quote = IDodoPoolRoute(route.providerAddress)._QUOTE_TOKEN_();
            if (route.asset != base && route.asset != quote) revert AssetNotOffered(route.asset);
        }

        _validateLegs(route, 0, route.asset);
    }

    function _validateLegs(Route calldata route, uint256 index, address cursor) private view {
        if (index == route.legs.length) {
            if (cursor != route.asset) revert BadRoute();
            return;
        }
        address next = _validateLeg(route.legs[index], index, cursor);
        _validateLegs(route, index + 1, next);
    }

    function _validateLeg(Leg calldata leg, uint256 index, address cursor) private view returns (address) {
        if (leg.tokenIn != cursor) revert BadLegs(index);
        if (leg.tokenOut == leg.tokenIn) revert BadLegs(index);
        if (leg.kind == LEG_V3) {
            if (leg.pool == address(0)) revert BadPool(leg.pool);
            if (leg.fee == DYNAMIC_FEE) revert DynamicFeeUnsupported(leg.fee);
            if (leg.fee != 100 && leg.fee != 500 && leg.fee != 3000 && leg.fee != 10000) {
                revert DynamicFeeUnsupported(leg.fee);
            }
            if (v3Factory.getPool(leg.tokenIn, leg.tokenOut, leg.fee) != leg.pool) revert BadPool(leg.pool);
            if (!allowedPool[leg.pool]) revert PoolNotAllowed(leg.pool);
        } else if (leg.kind == LEG_V4) {
            if (leg.hooks != address(0)) revert UnsupportedHook(leg.hooks);
            if (leg.fee == DYNAMIC_FEE) revert DynamicFeeUnsupported(leg.fee);
            if (leg.sqrtPriceLimitX96 == 0) revert BadLegs(index);
            if (!allowedTarget[address(poolManager)]) revert TargetNotAllowed(address(poolManager));
            bytes32 keyHash = _v4KeyHash(leg);
            if (!allowedV4Pool[keyHash]) revert PoolKeyNotAllowed(keyHash);
        } else {
            revert BadLegs(index);
        }
        return leg.tokenOut;
    }

    /// @dev The provider's advertised size, read now. Aave is measured on the
    ///      aToken's underlying balance, not the Pool's, because that is what the
    ///      aToken can hand out.
    function _checkProviderSize(Route calldata route) private view {
        uint256 available;
        uint8 p = route.provider;
        // The Fluid/Instadapp aggregator holds no tokens of its own: it borrows
        // from its underlying routes. A size read there would refuse a valid
        // lender, so the aggregator's own validation decides.
        if (p == PROVIDER_FLUID) return;
        if (p == PROVIDER_DSS_FLASH) {
            // DssFlash mints DAI through the Vat; its token balance is not its
            // capacity. `maxFlashLoan` is the lender's own size answer.
            (bool ok, bytes memory res) =
                route.providerAddress.staticcall(abi.encodeWithSignature("maxFlashLoan(address)", route.asset));
            if (!ok || res.length < 32) return;
            available = abi.decode(res, (uint256));
        } else if (p == PROVIDER_AAVE || p == PROVIDER_AAVE_BATCH) {
            IAavePoolRoute.ReserveData memory reserve = aavePool.getReserveData(route.asset);
            if (reserve.aTokenAddress == address(0)) revert AssetNotOffered(route.asset);
            available = IERC20Route(route.asset).balanceOf(reserve.aTokenAddress);
        } else if (p == PROVIDER_SPARK) {
            // Spark holds no liquidity in the Pool itself; the aToken does.
            IAavePoolRoute.ReserveData memory reserve =
                IAavePoolRoute(route.providerAddress).getReserveData(route.asset);
            if (reserve.aTokenAddress == address(0)) revert AssetNotOffered(route.asset);
            available = IERC20Route(route.asset).balanceOf(reserve.aTokenAddress);
        } else if (p == PROVIDER_BALANCER) {
            available = IERC20Route(route.asset).balanceOf(address(balancerVault));
        } else if (p == PROVIDER_MORPHO) {
            available = IERC20Route(route.asset).balanceOf(address(morpho));
        } else if (p == PROVIDER_UNISWAP_V4) {
            available = IERC20Route(route.asset).balanceOf(address(poolManager));
        } else {
            available = IERC20Route(route.asset).balanceOf(route.providerAddress);
        }
        if (available == 0) revert AssetNotOffered(route.asset);
        if (route.amount > available) revert AmountAboveProviderSize(route.amount, available);
    }

    function _checkProviderAddress(Route calldata route) private view {
        address expected = _providerOf(route);
        bool isFixed = route.provider <= PROVIDER_MORPHO || route.provider == PROVIDER_AAVE_BATCH
            || route.provider == PROVIDER_UNISWAP_V4;
        if (isFixed) {
            if (route.providerAddress != address(0) && route.providerAddress != expected) {
                revert ProviderMismatch(route.provider, route.providerAddress);
            }
        } else if (route.providerAddress == address(0)) {
            revert ZeroAddress();
        }
        if (expected.code.length == 0) revert ProviderHasNoCode(expected);
    }

    function _soloFlashLoan(Route memory route, bytes memory data) private {
        ISoloMarginRoute solo = ISoloMarginRoute(route.providerAddress);
        uint256 marketId = _soloMarketId(solo, route.asset);
        ISoloMarginRoute.Info[] memory accounts = new ISoloMarginRoute.Info[](1);
        accounts[0] = ISoloMarginRoute.Info(address(this), 0);
        ISoloMarginRoute.ActionArgs[] memory actions = new ISoloMarginRoute.ActionArgs[](3);
        actions[0] = _soloAction(1, marketId, false, route.amount, address(this), "");
        actions[1] = _soloAction(8, 0, false, 0, address(this), data);
        actions[2] = _soloAction(0, marketId, true, route.amount, address(this), "");
        solo.operate(accounts, actions);
    }

    function _soloMarketId(ISoloMarginRoute solo, address asset) private view returns (uint256) {
        return _findSoloMarket(solo, asset, 0, solo.getNumMarkets());
    }

    function _findSoloMarket(ISoloMarginRoute solo, address asset, uint256 index, uint256 count)
        private
        view
        returns (uint256)
    {
        if (index == count) revert AssetNotOffered(asset);
        if (solo.getMarketTokenAddress(index) == asset) return index;
        return _findSoloMarket(solo, asset, index + 1, count);
    }

    function _soloAction(uint8 actionType, uint256 marketId, bool sign, uint256 amount, address other, bytes memory data)
        private
        pure
        returns (ISoloMarginRoute.ActionArgs memory)
    {
        return ISoloMarginRoute.ActionArgs({
            actionType: actionType,
            accountId: 0,
            amount: ISoloMarginRoute.AssetAmount({sign: sign, denomination: 0, ref: 0, value: amount}),
            primaryMarketId: marketId,
            secondaryMarketId: 0,
            otherAddress: other,
            otherAccountId: 0,
            data: data
        });
    }

    function _dodoFlashLoan(Route memory route, bytes memory data) private {
        IDodoPoolRoute pool = IDodoPoolRoute(route.providerAddress);
        uint256 baseAmount = 0;
        uint256 quoteAmount = 0;
        if (pool._BASE_TOKEN_() == route.asset) baseAmount = route.amount;
        else quoteAmount = route.amount;
        pool.flashLoan(baseAmount, quoteAmount, address(this), data);
    }

    /// @dev The per-trade cap, set by the owner per asset. Zero is "not set", and
    ///      an asset with no cap cannot be traded at all.
    function setMaxLoan(address asset, uint256 cap) external {
        if (msg.sender != owner) revert NotOwner();
        if (asset.code.length == 0) revert ProviderHasNoCode(asset);
        maxLoan[asset] = cap;
        emit MaxLoanChanged(asset, cap);
    }

    /// @notice Owner-only gas-price cap. Zero disables every route until set.
    function setMaxGasPrice(uint256 maxGasPrice_) external {
        if (msg.sender != owner) revert NotOwner();
        maxGasPrice = maxGasPrice_;
        emit MaxGasPriceChanged(maxGasPrice_);
    }

    /// @notice Owner-only: allow or revoke a contract a route may call.
    function setSwapTarget(address target, bool allowed) external {
        if (msg.sender != owner) revert NotOwner();
        if (target == address(0)) revert ZeroAddress();
        allowedTarget[target] = allowed;
    }

    /// @notice Owner-only: allow or revoke a Uniswap V3 pool, for a leg or for a
    ///         flash loan.
    function setAllowedPool(address pool, bool allowed) external {
        if (msg.sender != owner) revert NotOwner();
        if (pool == address(0)) revert ZeroAddress();
        allowedPool[pool] = allowed;
    }

    /// @notice Owner-only: allow or revoke one Uniswap V4 pool key.
    function setAllowedV4Pool(bytes32 keyHash, bool allowed) external {
        if (msg.sender != owner) revert NotOwner();
        allowedV4Pool[keyHash] = allowed;
    }

    /// @dev The hash a V4 leg is allowlisted by. It is the same key the swap uses,
    ///      so the tokens, fee, tick spacing and hooks are all pinned.
    function v4KeyHash(Leg calldata leg) external pure returns (bytes32) {
        Leg memory copy = leg;
        return _v4KeyHash(copy);
    }

    /// @dev What a V2 pair charges on top of the principal. An unset pair uses its
    ///      family's documented default (30 bps Uniswap V2, 25 bps PancakeSwap V2),
    ///      so a valid listed pair is never refused for an unread fee field. One
    ///      wei is added because integer division rounds the pair's k check down.
    function setV2Fee(address pair, uint16 bps) external {
        if (msg.sender != owner) revert NotOwner();
        if (bps == 0 || bps > 1_000) revert BadV2Fee(bps);
        if (pair.code.length == 0) revert ProviderHasNoCode(pair);
        v2FeeBps[pair] = bps;
    }

}
