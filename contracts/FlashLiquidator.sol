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

    function emitCoinbaseBribePaid(address coinbase, uint256 amount) external;
    function emitLiquidationAttempt(address user, uint256 attempt, uint256 amount) external;
    function emitPendingChanged(bytes32 pendingHash) external;
    function emitActiveProviderChanged(address provider) external;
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
    /// @dev Aave V3 account snapshot in the pool's base currency. The sixth
    ///      field is the health factor, 1e18 = 1.00; type(uint256).max when the
    ///      account has no debt.
    function getUserAccountData(address user)
        external
        view
        returns (
            uint256 totalCollateralBase,
            uint256 totalDebtBase,
            uint256 availableBorrowsBase,
            uint256 currentLiquidationThreshold,
            uint256 ltv,
            uint256 healthFactor
        );

    function liquidationCall(
        address collateralAsset,
        address debtAsset,
        address user,
        uint256 debtToCover,
        bool receiveAToken
    ) external;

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
/// fee; the vault enforces its own repayment, so a fee it charges is refused
/// there, not here. A hooked vault is accepted when it can be read.
interface IEulerVaultRoute {
    function flashLoan(uint256 amount, bytes calldata data) external;
    function hook() external view returns (address);
}

interface IDssFlashRoute {
    function flashLoan(address receiver, address token, uint256 amount, bytes calldata data) external returns (bool);
    function maxFlashLoan(address token) external view returns (uint256);
}

interface IWethRoute {
    function withdraw(uint256 amount) external;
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
 * @title UniversalLiquidatorBase
 * @notice Shared storage, errors, events and helpers for the universal
 *         liquidator. One canonical file, one deployable contract
 *         (`FlashLiquidator`), one callback module (`UniversalCallbacks`) that
 *         stays separate only because of the EIP-170 runtime size limit.
 *
 * @dev The chain differences are settings, not code:
 *
 *      - Constructor (immutable, shared by every chain): `owner`, `operator`,
 *        Aave V3 Pool, Balancer V2 Vault, SwapRouter02, Aave oracle and the
 *        default profit floor in basis points. These seven are the arguments the
 *        live mainnet contract already takes.
 *      - `configureUniversal` (owner-only, once, at deploy or init): Morpho
 *        Blue, the Uniswap V4 PoolManager, the Uniswap V3 factory, the wrapped
 *        native token, the default V3/V4 fee tier, and the list of flash-loan
 *        provider ids that exist on this chain. Until it runs, `execute` and
 *        `liquidateRoute` refuse every provider with `ProviderNotEnabled`; the
 *        legacy `liquidate` path keeps using the Balancer Vault it was
 *        constructed with.
 *      - Owner-settable at any time: operator, pause, profit floor, per-asset
 *        debt caps, gas-price cap, allowed swap targets, allowed packed paths,
 *        allowed Uniswap V3 pools, allowed Uniswap V4 pool keys, per-pair V2
 *        fees, and (after configuration) which providers are enabled.
 *
 *      Three entry points share one guarded settlement core:
 *
 *      1. `liquidate(Params)` — the live mainnet ABI: Balancer V2 flash loan,
 *         Aave `liquidationCall`, packed Uniswap V3 path, `Liquidated` event.
 *      2. `liquidateRoute(LiquidationRoute)` — Aave `liquidationCall` funded by
 *         any enabled provider (ids 1 to 18) and swapped back through one or
 *         more Uniswap V3 or V4 legs. Closes UNI-06: a V4 pool is now reachable
 *         from the liquidator.
 *      3. `execute(Route)` — the multi-provider, multi-leg swap route (borrow
 *         from any enabled provider, swap through V3/V4 legs, repay, pay owner).
 *
 *      Every entry is keeper-only (owner or operator), non-reentrant, paused-
 *      aware, gas-capped, per-asset capped, deadline-bound, and pays profit only
 *      to the immutable cold owner.
 */
abstract contract UniversalLiquidatorBase {
    // --- Errors ---------------------------------------------------------------
    error NotOwner();
    error NotOperator();
    error Paused();
    error ZeroAddress();
    error NotSelf();
    error NotProfitable(uint256 available, uint256 required);
    /// @dev Aave repaid less than the flash loan borrowed, and the unspent loan
    ///      plus the swap's output still cannot return principal plus fee.
    error RepayShortfall(uint256 available, uint256 required);
    error ApproveFailed();
    error TransferFailed();
    /// The callback was invoked for parameters this contract did not just send.
    error NotPending();
    error BorrowerHealthy(address user, uint256 healthFactor);
    error DeadlineExpired();
    error BadPrice();
    error BadDecimals();
    error BadBps();
    error BadRoles();
    /// The Aave account-data staticcall failed or returned a short answer.
    error HealthReadFailed();
    /// The packed swap path is not on the owner's allowlist.
    error PathNotAllowed(bytes32 pathHash);
    /// The swap target is not on the owner's allowlist.
    error SwapTargetNotAllowed(address target);
    /// The liquidation delivered no collateral, so there is nothing to sell.
    error NothingSeized();
    error BadRoute();
    error Reentrancy();
    error CapUnset(address asset);
    error AboveTradeCap(uint256 requested, uint256 cap);
    error GasCapUnset();
    error GasPriceAboveCap(uint256 gasPrice, uint256 cap);
    error EthTransferFailed();
    error NothingToRescue();
    error UnknownProvider(uint8 provider);
    error AssetNotOffered(address asset);
    error AmountAboveProviderSize(uint256 requested, uint256 available);
    error TooManyLegs(uint256 legs);
    error BadLegs(uint256 index);
    error BadPool(address pool);
    error DynamicFeeUnsupported(uint24 fee);
    error UnsupportedHook(address hooks);
    error NotProvider(address caller);
    error NotInitialised();
    error UnsupportedProvider(uint8 provider);
    error ProviderHasNoCode(address provider);
    error ProviderMismatch(uint8 provider, address given);
    error BadV2Fee(uint16 bps);
    error PoolNotAllowed(address pool);
    error PoolKeyNotAllowed(bytes32 keyHash);
    error TargetNotAllowed(address target);
    /// @dev The provider id is valid but not enabled on this chain by
    ///      `configureUniversal` / `setProviderEnabled`.
    error ProviderNotEnabled(uint8 provider);
    /// @dev The one-time chain configuration has already run.
    error AlreadyConfigured();
    error BadBribeBps(uint16 bps);
    error BribeFailed();
    error TooManyLiquidations(uint256 count);

    // --- Events ---------------------------------------------------------------
    /// @notice Emitted once per successful liquidation, after the profit is paid.
    event Liquidated(
        address indexed user,
        address indexed debtAsset,
        address indexed collateralAsset,
        uint256 debtCovered,
        uint256 collateralSeized,
        uint256 flashFee,
        uint256 profit
    );
    /// @notice Emitted once per settled route.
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
    event PathAllowedChanged(bytes32 indexed pathHash, bool allowed);
    event SwapTargetAllowedChanged(address indexed target, bool allowed);
    event Rescued(address indexed token, address indexed to, uint256 amount);
    event MaxLoanChanged(address indexed asset, uint256 cap);
    event MaxGasPriceChanged(uint256 maxGasPrice);
    event PendingChanged(bytes32 pendingHash);
    event ActiveProviderChanged(address indexed provider);
    event FlashPendingChanged(bytes32 pendingFlashHash);
    /// @notice The one-time per-chain settings were recorded.
    event Configured(address morpho, address poolManager, address v3Factory, address weth, uint24 swapFee);
    /// @notice A flash-loan provider was enabled or disabled for this chain.
    event ProviderEnabledChanged(uint8 indexed provider, bool enabled);
    event CoinbaseBribeBpsChanged(uint16 bps);
    event CoinbaseBribePaid(address indexed coinbase, uint256 amount);
    event LiquidationAttempt(address indexed user, uint256 attempt, uint256 amount);
    event AllowedPoolChanged(address indexed pool, bool allowed);
    event AllowedV4PoolChanged(bytes32 indexed keyHash, bool allowed);
    event V2FeeChanged(address indexed pair, uint16 bps);

    // --- Constants ------------------------------------------------------------
    uint8 internal constant PROVIDER_AAVE = 1;
    uint8 internal constant PROVIDER_BALANCER = 2;
    uint8 internal constant PROVIDER_MORPHO = 3;
    uint8 internal constant PROVIDER_UNISWAP_V3 = 4;
    uint8 internal constant PROVIDER_COMPOUND = 5;
    uint8 internal constant PROVIDER_EULER = 6;
    uint8 internal constant PROVIDER_SPARK = 7;
    uint8 internal constant PROVIDER_UNISWAP_V2 = 8;
    uint8 internal constant PROVIDER_EQUALIZER = 9;
    uint8 internal constant PROVIDER_SOLO = 10;
    uint8 internal constant PROVIDER_DSS_FLASH = 11;
    uint8 internal constant PROVIDER_AAVE_BATCH = 12;
    uint8 internal constant PROVIDER_BALANCER_V3 = 13;
    uint8 internal constant PROVIDER_UNISWAP_V4 = 14;
    uint8 internal constant PROVIDER_PANCAKE_V2 = 15;
    uint8 internal constant PROVIDER_PANCAKE_V3 = 16;
    uint8 internal constant PROVIDER_DODO = 17;
    uint8 internal constant PROVIDER_FLUID = 18;

    uint8 public constant LEG_V3 = 1;
    uint8 public constant LEG_V4 = 2;

    /// @dev A route is a chain, not a graph: four legs is already three venues
    ///      more than the measured routes needed, and an unbounded array is an
    ///      unbounded gas bill.
    uint256 internal constant MAX_LEGS = 4;
    uint256 public constant MAX_BATCH = 16;
    uint256 internal constant RETRY_SCALE_NUM = 9;
    uint256 internal constant RETRY_SCALE_DEN = 10;
    uint256 internal constant MAX_LIQUIDATION_ATTEMPTS = 4;

    /// @dev Uniswap V4 encodes a dynamic fee pool as this sentinel. The keeper
    ///      cannot price it before execution, so the contract refuses it.
    uint24 internal constant DYNAMIC_FEE = 0x800000;

    /// @dev What the one-shot callback binding was set for.
    uint8 internal constant KIND_ROUTE = 1;
    uint8 internal constant KIND_LEGACY = 2;
    uint8 internal constant KIND_LIQUIDATION = 3;

    bytes32 internal constant V4_FLASH_TAG = keccak256("UniversalLiquidator.v4Flash");

    // --- Immutable wiring (constructor) ---------------------------------------
    /// @notice Cold key: receives all profit and is the only address that can
    ///         change settings. Immutable: it can never be transferred.
    address public immutable owner;
    /// @notice Aave V3 Pool (also the immutable provider id 1 and 12).
    IAavePoolRoute public immutable pool;
    /// @notice Balancer V2 Vault (the legacy `liquidate` lender, provider id 2).
    IBalancerVaultRoute public immutable vault;
    /// @notice Uniswap V3 SwapRouter02.
    ISwapRouter02Route public immutable router;
    /// @notice Aave oracle, used by the USD-denominated route floor.
    IAaveOracleRoute public immutable oracle;

    // --- Mutable state (init and owner settings) ------------------------------
    /// @notice Hot keeper key. May liquidate; can never move funds to itself.
    address public operator;
    /// @notice Share of WETH-denominated liquidation profit paid to block.coinbase, in bps (max 2000).
    uint16 public coinbaseBribeBps;
    /// @notice Owner-controlled circuit breaker, checked before the loan and
    ///         again inside the callback.
    bool public paused;
    /// @notice Minimum profit in basis points of the debt repaid. Owner-set.
    uint256 public minProfitBps;
    /// @notice Hash of the parameters the entry point is currently executing.
    bytes32 public pending;

    /// @notice Morpho Blue, set once by `configureUniversal`.
    address public morpho;
    /// @notice Uniswap V4 PoolManager, set once by `configureUniversal`.
    address public poolManager;
    /// @notice Uniswap V3 factory, set once by `configureUniversal`.
    address public v3Factory;
    /// @notice Wrapped native token of this chain, set once by `configureUniversal`.
    address public weth;
    /// @notice Default Uniswap V3/V4 fee tier used when a leg names fee 0.
    uint24 public swapFee;

    /// @notice Flash-loan providers that exist on this chain. Enabled at deploy
    ///         or init by `configureUniversal`, adjustable with
    ///         `setProviderEnabled`.
    mapping(uint8 => bool) public providerEnabled;

    /// @dev The one address allowed to enter a callback for the loan in flight.
    address internal _activeProvider;

    /// @notice Packed swap paths the owner allows, keyed by `keccak256(path)`.
    mapping(bytes32 => bool) public allowedPath;
    /// @notice Contracts the swap may call (legacy packed-path target allowlist).
    mapping(address => bool) public swapTargetAllowed;
    /// @notice Uniswap V3 pools a leg or a flash loan may use.
    mapping(address => bool) public allowedPool;
    /// @notice Uniswap V4 pools, keyed by `keccak256(abi.encode(PoolKey))`.
    mapping(bytes32 => bool) public allowedV4Pool;
    /// @notice Per-pair override for a V2 pair's fee in basis points. Zero means
    ///         the family default (30 bps Uniswap V2, 25 bps PancakeSwap V2).
    mapping(address => uint16) public v2FeeBps;
    /// @notice Most debt one entry may cover or borrow per asset. Zero means not
    ///         set, and an unset asset is refused.
    mapping(address => uint256) public maxLoan;
    /// @notice Most tx.gasprice allowed. Zero means not set, and calls are refused.
    uint256 public maxGasPrice;


    // --- Types ----------------------------------------------------------------
    struct Params {
        address collateralAsset;
        address debtAsset;
        address user;
        uint256 debtToCover;
        bytes swapPath;
        /// @dev Unix seconds. Checked at the door and again before the swap, and
        ///      handed to the router, which refuses a late inclusion itself.
        uint256 deadline;
    }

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
        /// @dev Minimum output of this leg in tokenOut units. V3 passes it to
        ///      SwapRouter02 as amountOutMinimum; V4 checks the measured output
        ///      in the callback and after the leg. Zero disables the leg bound.
        uint256 minOut;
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

    /// @notice Aave liquidation funded by any enabled provider, with the seized
    ///         collateral swapped back to the debt asset through V3 or V4 legs.
    struct LiquidationRoute {
        uint8 provider;
        address providerAddress;
        address collateralAsset;
        address debtAsset;
        address user;
        uint256 debtToCover;
        /// @dev Extra floor in debt-asset units on top of the bps rule. Zero
        ///      means only the owner's `minProfitBps` rule applies.
        uint256 minProfit;
        uint256 deadline;
        Leg[] legs;
    }

    /// @notice The per-chain settings recorded once by `configureUniversal`.
    struct ChainSettings {
        address morpho;
        address poolManager;
        address v3Factory;
        address weth;
        uint24 swapFee;
        uint8[] providers;
    }

    /// @dev What the pending callback is working on, decoded once by `_open`.
    struct Plan {
        uint8 kind;
        uint8 provider;
        address providerAddress;
        address asset;
        uint256 amount;
        uint256 deadline;
        Leg[] legs;
        address collateralAsset;
        address user;
        bytes swapPath;
        uint256 minOut;
        uint256 minProfitUsd;
        uint256 minProfit;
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
        vault = IBalancerVaultRoute(vault_);
        pool = IAavePoolRoute(pool_);
        router = ISwapRouter02Route(router_);
        oracle = IAaveOracleRoute(oracle_);
        minProfitBps = minProfitBps_;
        swapTargetAllowed[router_] = true;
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

    // --- Shared helpers -------------------------------------------------------
    function _checkGas() internal view {
        uint256 cap = maxGasPrice;
        if (cap == 0) revert GasCapUnset();
        if (tx.gasprice > cap) revert GasPriceAboveCap(tx.gasprice, cap);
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

    /// @dev Zero-first approval: the loop sets the allowance to 0, then to the
    ///      requested amount (one pass when the amount is 0). Some tokens such as
    ///      USDT refuse a non-zero change, so the clear comes first. Adopted from
    ///      the verified winner FlashLiquidatorV8 `_safeApprove` rule, rewritten
    ///      as a compact raw call to keep the deploy initcode under EIP-3860.
    function _approve(address token, address spender, uint256 amount) internal {
        for (uint256 v = 0; ; v = amount) {
            bool bad;
            assembly {
                let ptr := mload(0x40)
                mstore(ptr, 0x095ea7b300000000000000000000000000000000000000000000000000000000)
                mstore(add(ptr, 4), spender)
                mstore(add(ptr, 36), v)
                let ok := call(gas(), token, 0, ptr, 68, ptr, 32)
                let got := returndatasize()
                if or(iszero(ok), and(gt(got, 31), iszero(mload(ptr)))) { bad := 1 }
            }
            if (bad) revert ApproveFailed();
            if (v == amount) break;
        }
    }

    function _transfer(address token, address to, uint256 amount) internal {
        (bool ok, bytes memory data) =
            token.call(abi.encodeWithSignature("transfer(address,uint256)", to, amount));
        if (!ok || (data.length != 0 && !abi.decode(data, (bool)))) revert TransferFailed();
    }

    /// @dev Floor in debt-asset units: `minProfitBps` of the debt the Pool
    ///      actually repaid. A liquidation bonus is also a share of that debt,
    ///      and neither number comes from the caller's route.
    function _profitFloor(uint256 covered) internal view returns (uint256) {
        uint256 bps = minProfitBps;
        if (bps == 0 || covered == 0) return 0;
        return (covered * bps) / 10_000;
    }

    /// @dev Route floor in the route asset's units: the larger of the bps rule
    ///      and the caller's USD floor converted with the Aave oracle.
    function _floor(address asset, uint256 borrowed, uint256 minProfitUsd) internal view returns (uint256) {
        uint256 fromBps = minProfitBps == 0 ? 0 : (borrowed * minProfitBps) / 10_000;
        if (minProfitUsd == 0) return fromBps;
        uint256 price = oracle.getAssetPrice(asset);
        if (price == 0) revert BadPrice();
        uint256 decimals = _decimals(asset);
        uint256 fromUsd = (minProfitUsd * (10 ** decimals)) / price;
        return fromBps > fromUsd ? fromBps : fromUsd;
    }

    /// @dev The address a provider id calls, and the address that is repaid.
    function _providerOf(uint8 provider, address providerAddress) internal view returns (address) {
        if (provider == PROVIDER_AAVE || provider == PROVIDER_AAVE_BATCH) return address(pool);
        if (provider == PROVIDER_BALANCER) return address(vault);
        if (provider == PROVIDER_MORPHO) return morpho;
        if (provider == PROVIDER_UNISWAP_V4) return poolManager;
        return providerAddress;
    }

    /// @dev True for the families that take their repayment with `transferFrom`
    ///      instead of checking their own balance.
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

    function _v3Side(address pair, address asset, uint256 amount)
        internal
        view
        returns (uint256 amount0, uint256 amount1)
    {
        if (asset == IUniswapV3PoolRoute(pair).token0()) return (amount, 0);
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
    ///      PoolManager sorts it. A leg with fee 0 uses the chain default.
    function _v4KeyHash(Leg memory leg) internal pure returns (bytes32) {
        return keccak256(abi.encode(_poolKey(leg, leg.tokenIn < leg.tokenOut)));
    }

    /// @dev Which entry set `pending`: KIND_ROUTE, KIND_LEGACY or
    ///      KIND_LIQUIDATION. Transient slot 2: only meaningful inside the
    ///      transaction that set `pending`, and cleared with it.
    function _setPendingKind(uint8 kind) internal {
        assembly {
            tstore(2, kind)
        }
    }

    function _pendingKind() internal view returns (uint8 kind) {
        assembly {
            kind := tload(2)
        }
    }

    /// @dev One-shot binding for a V4 flash-accounting loan lives in transient
    ///      slot 3: it is only meaningful inside the current transaction.
    function _setPendingFlash(bytes32 value) internal {
        assembly {
            tstore(3, value)
        }
    }

    /// @dev Reads the V4 flash binding from transient slot 3.
    function _pendingFlashHash() internal view returns (bytes32 value) {
        assembly {
            value := tload(3)
        }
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

    /// @dev Pending coinbase bribe, withdrawn to ETH in settlement and paid by
    ///      the keeper entry point after the lender callback returns.
    function _setPendingBribe(uint256 value) internal {
        assembly {
            tstore(4, value)
        }
    }

    function _payPendingBribe() internal onlyKeeper {
        uint256 bribe;
        assembly {
            bribe := tload(4)
            tstore(4, 0)
        }
        if (bribe == 0) return;
        (bool paid,) = payable(block.coinbase).call{value: bribe}("");
        if (!paid) revert BribeFailed();
    }

    function _clearActiveProvider() internal {
        _activeProvider = address(0);
        emit ActiveProviderChanged(address(0));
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

    /// @dev The debt side falls: the Pool pulls the repaid amount out.
    function _decrease(uint256 before, uint256 afterBalance) internal pure returns (uint256) {
        return before > afterBalance ? before - afterBalance : 0;
    }

    /// @dev The collateral side rises: the Pool hands the seized underlying in.
    function _increase(uint256 before, uint256 afterBalance) internal pure returns (uint256) {
        return afterBalance > before ? afterBalance - before : 0;
    }

}

/**
 * @title UniversalCallbacks
 * @notice The callback module of the universal liquidator. Deployed once by the
 *         `FlashLiquidator` constructor and reached only through its
 *         `delegatecall` shims.
 *
 * @dev Why this is a separate contract: the universal contract plus the
 *      eighteen provider callbacks, the loan dispatcher and the settlement
 *      paths do not fit in one EIP-170 runtime of 24,576 bytes. The module has
 *      no storage of its own and no owner: it runs in the liquidator's storage
 *      through `delegatecall`, the target is an immutable set in the constructor
 *      with no setter, and its code length is checked at construction. Only
 *      callbacks and the loan dispatcher live here.
 *
 *      Every callback follows the same order: the caller is the expected
 *      provider (or the one active provider recorded at the door), the pause is
 *      re-checked, the one-shot hash is consumed, the provider's observed loan is
 *      compared with the pending request, and only then does value move.
 */
contract UniversalCallbacks is UniversalLiquidatorBase {
    /// @dev This module's own address, so `borrow` refuses a direct call and
    ///      runs only through the liquidator's delegatecall.
    address private immutable _self;

    constructor(
        address owner_,
        address operator_,
        address vault_,
        address pool_,
        address router_,
        address oracle_,
        uint256 minProfitBps_
    )
        UniversalLiquidatorBase(owner_, operator_, vault_, pool_, router_, oracle_, minProfitBps_)
    {
        _self = address(this);
    }

    // --- Pending binding ------------------------------------------------------
    /// @dev Checks the one-shot hash, clears it, re-checks the pause, and decodes
    ///      the request that was bound into one plan. The kind decides which
    ///      struct is decoded and which settlement runs.
    function _open(bytes memory data) private returns (Plan memory q) {
        if (keccak256(data) != pending) revert NotPending();
        q.kind = _pendingKind();
        pending = bytes32(0);
        _setPendingKind(0);
        emit PendingChanged(bytes32(0));
        if (paused) revert Paused();

        if (q.kind == KIND_ROUTE) {
            Route memory r = abi.decode(data, (Route));
            q.provider = r.provider;
            q.providerAddress = r.providerAddress;
            q.asset = r.asset;
            q.amount = r.amount;
            q.deadline = r.deadline;
            q.legs = r.legs;
            q.minOut = r.minOut;
            q.minProfitUsd = r.minProfitUsd;
        } else if (q.kind == KIND_LIQUIDATION) {
            LiquidationRoute memory l = abi.decode(data, (LiquidationRoute));
            q.provider = l.provider;
            q.providerAddress = l.providerAddress;
            q.asset = l.debtAsset;
            q.amount = l.debtToCover;
            q.deadline = l.deadline;
            q.legs = l.legs;
            q.collateralAsset = l.collateralAsset;
            q.user = l.user;
            q.minProfit = l.minProfit;
        } else if (q.kind == KIND_LEGACY) {
            Params memory p = abi.decode(data, (Params));
            q.provider = PROVIDER_BALANCER;
            q.asset = p.debtAsset;
            q.amount = p.debtToCover;
            q.deadline = p.deadline;
            q.collateralAsset = p.collateralAsset;
            q.user = p.user;
            q.swapPath = p.swapPath;
        } else {
            revert NotPending();
        }
    }

    /// @dev Settles whichever request was opened, with the provider's observed
    ///      loan.
    function _close(Plan memory q, uint256 borrowed, uint256 fee) private {
        if (q.kind == KIND_ROUTE) {
            _settleRoutePlan(q, borrowed, fee);
        } else {
            _settleLiquidationPlan(q, borrowed, fee);
        }
    }

    // --- Loan requests --------------------------------------------------------
    /// @dev One dispatcher for the eighteen lender families, shared by `execute`
    ///      and `liquidateRoute`. Runs in the liquidator's context through
    ///      `delegatecall`; a direct call to the module is refused.
    function borrow(uint8 provider, address providerAddress, address asset, uint256 amount, bytes calldata data)
        external
    {
        if (address(this) == _self) revert NotSelf();
        if (provider == PROVIDER_AAVE) {
            pool.flashLoanSimple(address(this), asset, amount, data, 0);
        } else if (provider == PROVIDER_AAVE_BATCH) {
            address[] memory assets = new address[](1);
            assets[0] = asset;
            uint256[] memory amounts = new uint256[](1);
            amounts[0] = amount;
            uint256[] memory modes = new uint256[](1);
            pool.flashLoan(address(this), assets, amounts, modes, address(this), data, 0);
        } else if (provider == PROVIDER_BALANCER_V3) {
            bytes memory unlocked = IBalancerV3VaultRoute(providerAddress).unlock(
                abi.encodeWithSelector(this.onBalancerV3FlashLoan.selector, data)
            );
            if (unlocked.length != 0) revert BadRoute();
        } else if (provider == PROVIDER_UNISWAP_V4) {
            bytes memory unlockData = abi.encode(V4_FLASH_TAG, data);
            bytes32 pendingFlash = keccak256(unlockData);
            _setPendingFlash(pendingFlash);
            emit FlashPendingChanged(pendingFlash);
            bytes memory unlocked = IUniswapV4PoolManagerRoute(poolManager).unlock(unlockData);
            if (unlocked.length != 0) revert BadRoute();
        } else if (provider == PROVIDER_SOLO) {
            _soloFlashLoan(providerAddress, asset, amount, data);
        } else if (provider == PROVIDER_DODO) {
            _dodoFlashLoan(providerAddress, asset, amount, data);
        } else if (provider == PROVIDER_PANCAKE_V2) {
            (uint256 p0, uint256 p1) = _v3Side(providerAddress, asset, amount);
            IUniswapV2PairRoute(providerAddress).swap(p0, p1, address(this), data);
        } else if (provider == PROVIDER_PANCAKE_V3) {
            (uint256 q0, uint256 q1) = _v3Side(providerAddress, asset, amount);
            IUniswapV3PoolRoute(providerAddress).flash(address(this), q0, q1, data);
        } else if (provider == PROVIDER_FLUID) {
            address[] memory ft = new address[](1);
            ft[0] = asset;
            uint256[] memory fa = new uint256[](1);
            fa[0] = amount;
            IFluidFlashRoute(providerAddress).flashLoan(ft, fa, 9, data, "");
        } else if (provider == PROVIDER_BALANCER) {
            address[] memory tokens = new address[](1);
            tokens[0] = asset;
            uint256[] memory amounts = new uint256[](1);
            amounts[0] = amount;
            vault.flashLoan(address(this), tokens, amounts, data);
        } else if (provider == PROVIDER_MORPHO) {
            IMorphoRoute(morpho).flashLoan(asset, amount, data);
        } else if (provider == PROVIDER_UNISWAP_V3) {
            (uint256 amount0, uint256 amount1) = _v3Side(providerAddress, asset, amount);
            IUniswapV3PoolRoute(providerAddress).flash(address(this), amount0, amount1, data);
        } else if (provider == PROVIDER_EULER) {
            // No token argument: the vault knows its own asset, and it moves it here.
            IEulerVaultRoute(providerAddress).flashLoan(amount, data);
        } else if (provider == PROVIDER_COMPOUND || provider == PROVIDER_EQUALIZER) {
            // One entry point for two families; the callback is what differs.
            ICometLikeRoute(providerAddress).flashLoan(address(this), asset, amount, data);
        } else if (provider == PROVIDER_SPARK) {
            address[] memory assets = new address[](1);
            assets[0] = asset;
            uint256[] memory amounts = new uint256[](1);
            amounts[0] = amount;
            uint256[] memory modes = new uint256[](1);
            modes[0] = 0; // no debt: the loan must be repaid in the callback
            ISparkPoolRoute(providerAddress).flashLoan(
                address(this), assets, amounts, modes, address(this), data, 0
            );
        } else if (provider == PROVIDER_UNISWAP_V2) {
            (uint256 amount0, uint256 amount1) = _v3Side(providerAddress, asset, amount);
            IUniswapV2PairRoute(providerAddress).swap(amount0, amount1, address(this), data);
        } else if (provider == PROVIDER_DSS_FLASH) {
            bool started = IDssFlashRoute(providerAddress).flashLoan(address(this), asset, amount, data);
            if (!started) revert BadRoute();
        } else {
            revert UnknownProvider(provider);
        }
    }

    // --- Provider callbacks ---------------------------------------------------
    /// @dev Aave V3 Pool `flashLoanSimple`.
    function executeOperation(address asset, uint256 amount, uint256 premium, address initiator, bytes calldata params)
        external
        returns (bool)
    {
        if (msg.sender != address(pool)) revert NotProvider(msg.sender);
        _clearActiveProvider();
        if (initiator != address(this)) revert NotPending();
        Plan memory q = _open(params);
        if (q.provider != PROVIDER_AAVE) revert NotProvider(msg.sender);
        if (asset != q.asset || amount != q.amount) revert BadRoute();
        _close(q, amount, premium);
        return true;
    }

    /// @dev Balancer V2 Vault `flashLoan`. Serves the legacy `liquidate` path
    ///      (kind KIND_LEGACY), `execute` and `liquidateRoute`.
    function receiveFlashLoan(
        address[] calldata,
        uint256[] calldata amounts,
        uint256[] calldata feeAmounts,
        bytes calldata userData
    ) external {
        if (msg.sender != address(vault)) revert NotProvider(msg.sender);
        _clearActiveProvider();
        Plan memory q = _open(userData);
        if (q.provider != PROVIDER_BALANCER) revert NotProvider(msg.sender);
        // The Vault's arrays must describe the loan this contract asked for.
        if (amounts.length != 1 || feeAmounts.length != 1) revert BadRoute();
        if (amounts[0] != q.amount) revert BadRoute();
        _close(q, amounts[0], feeAmounts[0]);
    }

    function onMorphoFlashLoan(uint256 assets, bytes calldata data) external {
        if (msg.sender != morpho) revert NotProvider(msg.sender);
        _clearActiveProvider();
        Plan memory q = _open(data);
        if (q.provider != PROVIDER_MORPHO) revert NotProvider(msg.sender);
        if (assets != q.amount) revert BadRoute();
        _close(q, assets, 0);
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
        Plan memory q = _open(data);
        if (q.provider != provider) revert NotProvider(msg.sender);
        uint256 fee = q.asset == IUniswapV3PoolRoute(msg.sender).token0() ? fee0 : fee1;
        _close(q, q.amount, fee);
    }

    /// @dev Balancer V3: the Vault calls this function inside `unlock`, then the
    ///      borrower `sendTo`s itself the tokens and settles the Vault's balance
    ///      delta with a transfer plus `settle` before the unlock ends.
    function onBalancerV3FlashLoan(bytes calldata data) external {
        if (msg.sender != _activeProvider) revert NotProvider(msg.sender);
        _clearActiveProvider();
        Plan memory q = _open(data);
        if (q.provider != PROVIDER_BALANCER_V3) revert NotProvider(msg.sender);
        IBalancerV3VaultRoute vault3 = IBalancerV3VaultRoute(msg.sender);
        vault3.sendTo(q.asset, address(this), q.amount);
        _close(q, q.amount, 0);
        if (vault3.settle(q.asset, q.amount) < q.amount) revert BadRoute();
    }

    /// @dev dYdX Solo Margin: `operate` executes Withdraw, then this Call, then
    ///      Deposit. The Deposit action pulls the repayment with the allowance
    ///      the settlement set for Solo.
    function callFunction(address sender, ISoloMarginRoute.Info calldata account, bytes calldata data) external {
        if (msg.sender != _activeProvider) revert NotProvider(msg.sender);
        _clearActiveProvider();
        Plan memory q = _open(data);
        if (q.provider != PROVIDER_SOLO) revert NotProvider(msg.sender);
        if (sender != address(this) || account.owner != address(this)) revert BadRoute();
        // Solo's Withdraw and Deposit go through par and round against the
        // account; the 2 wei headroom keeps it collateralized at the end.
        _close(q, q.amount, 2);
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
        Plan memory q = _open(data);
        if (q.provider != PROVIDER_DODO || sender != address(this)) revert BadRoute();
        uint256 borrowed = IDodoPoolRoute(msg.sender)._BASE_TOKEN_() == q.asset ? baseAmount : quoteAmount;
        if (borrowed != q.amount) revert BadRoute();
        _close(q, borrowed, 0);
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
        Plan memory q = _open(data);
        uint8 p = q.provider;
        if (p != PROVIDER_COMPOUND && p != PROVIDER_EQUALIZER && p != PROVIDER_DSS_FLASH) {
            revert NotProvider(msg.sender);
        }
        // ERC-3156 borrowers require the lender to pass this contract as the
        // initiator; the same check holds for Comet, Equalizer and DssFlash.
        if (initiator != address(this)) revert NotPending();
        if (token != q.asset || amount != q.amount) revert BadRoute();
        _close(q, amount, fee);
        return keccak256("ERC3156FlashBorrower.onFlashLoan");
    }

    /// @dev Euler V2 EVault calls this with the data only: one argument, no fee,
    ///      no return value. The vault checks its own balance, so the repayment
    ///      is a transfer made in settlement.
    function onFlashLoan(bytes calldata data) external {
        if (msg.sender != _activeProvider) revert NotProvider(msg.sender);
        _clearActiveProvider();
        Plan memory q = _open(data);
        if (q.provider != PROVIDER_EULER) revert NotProvider(msg.sender);
        _close(q, q.amount, 0);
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
        Plan memory q = _open(params);
        uint8 p = q.provider;
        if (p != PROVIDER_SPARK && p != PROVIDER_AAVE_BATCH && p != PROVIDER_FLUID) {
            revert NotProvider(msg.sender);
        }
        if (initiator != address(this)) revert NotPending();
        if (assets.length != 1 || amounts.length != 1 || premiums.length != 1) revert BadRoute();
        if (assets[0] != q.asset || amounts[0] != q.amount) revert BadRoute();
        _close(q, amounts[0], premiums[0]);
        return true;
    }

    /// @dev A V2 pair pays out, then calls back, then checks its own k. The
    ///      repayment is a transfer made inside settlement.
    function uniswapV2Call(address sender, uint256 amount0, uint256 amount1, bytes calldata data) external {
        _v2Callback(PROVIDER_UNISWAP_V2, sender, amount0, amount1, data);
    }

    function pancakeCall(address sender, uint256 amount0, uint256 amount1, bytes calldata data) external {
        _v2Callback(PROVIDER_PANCAKE_V2, sender, amount0, amount1, data);
    }

    function _v2Callback(uint8 provider, address sender, uint256 amount0, uint256 amount1, bytes calldata data)
        private
    {
        if (msg.sender != _activeProvider) revert NotProvider(msg.sender);
        _clearActiveProvider();
        Plan memory q = _open(data);
        if (q.provider != provider) revert NotProvider(msg.sender);
        uint256 borrowed = amount0 > 0 ? amount0 : amount1;
        if (sender != address(this) || borrowed != q.amount) revert BadRoute();
        _close(q, borrowed, _v2Fee(provider, q.providerAddress, borrowed));
    }

    /// @dev PoolManager callback for a V4 leg, or for a V4 flash-accounting loan.
    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        if (msg.sender != poolManager) revert NotProvider(msg.sender);
        if (paused) revert Paused();
        if (_activeProvider != address(0)) _clearActiveProvider();
        IUniswapV4PoolManagerRoute pm = IUniswapV4PoolManagerRoute(poolManager);

        if (data.length >= 32 && abi.decode(data[:32], (bytes32)) == V4_FLASH_TAG) {
            if (keccak256(data) != _pendingFlashHash()) revert NotPending();
            _setPendingFlash(bytes32(0));
            emit FlashPendingChanged(bytes32(0));
            (, bytes memory routeData) = abi.decode(data, (bytes32, bytes));
            Plan memory q = _open(routeData);
            if (q.provider != PROVIDER_UNISWAP_V4) revert NotProvider(msg.sender);
            pm.take(q.asset, address(this), q.amount);
            pm.sync(q.asset);
            _close(q, q.amount, 0);
            uint256 settled = pm.settle();
            if (settled < q.amount) revert BadRoute();
            return "";
        }

        if (keccak256(data) != _pendingUnlockHash()) revert NotPending();
        _setPendingUnlock(bytes32(0));

        (Leg memory leg, uint256 amountIn, address recipient) = abi.decode(data, (Leg, uint256, address));

        // V4 keys are sorted by currency, so the swap direction follows the
        // token addresses, not the caller's field.
        bool zeroForOne = leg.tokenIn < leg.tokenOut;
        IUniswapV4PoolManagerRoute.PoolKey memory key = _poolKey(leg, zeroForOne);
        _syncAndSettle(leg.tokenIn, amountIn);

        int256 delta = pm.swap(
            key,
            IUniswapV4PoolManagerRoute.SwapParams({
                zeroForOne: zeroForOne,
                amountSpecified: _negateAmount(amountIn),
                sqrtPriceLimitX96: leg.sqrtPriceLimitX96
            }),
            ""
        );

        // BalanceDelta packs amount0 in the high 128 bits and amount1 in the
        // low ones.
        int256 amount0 = delta >> 128;
        int256 amount1 = (delta << 128) >> 128;
        // Exact input must owe the pool on the input side and pay on the output
        // side. A sign that says otherwise is a hook or a pool we did not price.
        int256 inDelta = zeroForOne ? amount0 : amount1;
        int256 outDelta = zeroForOne ? amount1 : amount0;
        if (inDelta >= 0 || outDelta <= 0) revert BadLegs(0);
        uint256 consumed = _toUint256(-inDelta) & type(uint128).max;

        // A partial fill stopped by `sqrtPriceLimitX96` consumes less than was
        // paid in; taking the remainder back zeroes the delta.
        if (amountIn > consumed) pm.take(leg.tokenIn, recipient, amountIn - consumed);

        uint256 outAmount = _toUint256(outDelta) & type(uint128).max;
        if (outAmount < leg.minOut) revert NotProfitable(outAmount, leg.minOut);
        pm.take(leg.tokenOut, recipient, outAmount);
        return "";
    }

    // --- Settlement: route ----------------------------------------------------
    /// @dev Repays the route's provider from what the legs returned and pays the
    ///      owner. Bounds are checked once, on the final balance.
    function _settleRoutePlan(Plan memory q, uint256 borrowed, uint256 fee) private {
        uint256 returned = _runLegs(q.legs, borrowed, q.deadline);
        if (returned < q.minOut) revert NotProfitable(returned, q.minOut);

        uint256 floor = _floor(q.asset, borrowed, q.minProfitUsd);
        uint256 required = fee + floor;
        // Measured on what the route returned, so dust already sitting here
        // cannot make a losing route look profitable.
        if (returned < required) revert NotProfitable(returned, required);

        uint256 owed = borrowed + fee;
        uint256 available = IERC20Route(q.asset).balanceOf(address(this));
        if (available < owed) revert NotProfitable(available, owed);
        // Two repayment styles, and the provider's own code decides which one
        // works: pullers get an allowance of exactly `owed`, the rest a transfer.
        address provider = _providerOf(q.provider, q.providerAddress);
        if (_pulls(q.provider)) {
            _approve(q.asset, provider, owed);
        } else {
            _transfer(q.asset, provider, owed);
        }
        uint256 profit = available - owed;
        if (profit > 0) _transfer(q.asset, owner, profit);
        IRouteEventSink(address(this)).emitRouteExecuted(q.provider, q.asset, borrowed, fee, returned, profit);
    }

    // --- Settlement: liquidation (universal route and legacy packed path) -----
    /// @dev Aave liquidation funded by any enabled provider: approve the Pool,
    ///      measure what it covered and seized, swap the seized collateral back
    ///      to the debt asset (through V3/V4 legs, or the legacy packed path),
    ///      repay the lender, pay the owner.
    function _settleLiquidationPlan(Plan memory q, uint256 borrowed, uint256 fee) private {
        if (_now() > q.deadline) revert DeadlineExpired();
        (uint256 covered, uint256 seized) = _liquidateAndMeasure(q.collateralAsset, q.asset, q.user, q.amount);

        uint256 owed = borrowed + fee;
        uint256 available;
        uint256 floor = _profitFloor(covered);
        if (q.kind == KIND_LIQUIDATION && q.minProfit > floor) floor = q.minProfit;
        {
            uint256 required = owed + floor;
            // Aave can cover less than requested (close factor). The part it did
            // not pull is still here and counts towards the repayment.
            uint256 unspent = borrowed > covered ? borrowed - covered : 0;
            uint256 beforeSwap = IERC20Route(q.asset).balanceOf(address(this));
            if (q.kind == KIND_LEGACY) {
                _swapPackedPath(q, seized, required > unspent ? required - unspent : 0);
            } else {
                _runLegs(q.legs, seized, q.deadline);
            }
            available = unspent + _increase(beforeSwap, IERC20Route(q.asset).balanceOf(address(this)));
            if (available < owed) revert RepayShortfall(available, owed);
            if (available < required) revert NotProfitable(available, required);
        }

        address provider = _providerOf(q.provider, q.providerAddress);
        if (_pulls(q.provider)) {
            _approve(q.asset, provider, owed);
        } else {
            _transfer(q.asset, provider, owed);
        }
        uint256 profit = available - owed;
        if (profit > 0 && coinbaseBribeBps != 0 && q.asset == weth) {
            uint256 bribe = (profit * uint256(coinbaseBribeBps)) / 10_000;
            if (bribe != 0) {
                profit -= bribe;
                IFlashLiquidatorEvents(address(this)).emitCoinbaseBribePaid(block.coinbase, bribe);
                IWethRoute(weth).withdraw(bribe);
                _setPendingBribe(bribe);
            }
        }
        // The builder tip is paid out of profit and may never eat the floor.
        // Adopted from verified winner FlashLiquidatorV8: re-check net profit
        // after the bribe, not only before it.
        if (profit < floor) revert NotProfitable(owed + profit, owed + floor);
        if (profit > 0) _transfer(q.asset, owner, profit);

        IFlashLiquidatorEvents(address(this)).emitLiquidated(
            q.user, q.asset, q.collateralAsset, covered, seized, fee, profit
        );
    }

    /// @dev Shared Aave step: approve the debt, call `liquidationCall`, measure
    ///      both sides as deltas, revoke the unused approval. Dust sent here
    ///      cannot move either measurement.
    function _liquidateAndMeasure(address collateralAsset, address debtAsset, address user, uint256 debtToCover)
        private
        returns (uint256 covered, uint256 seized)
    {
        _approve(debtAsset, address(pool), debtToCover);
        (covered, seized) = _attemptLiquidation(collateralAsset, debtAsset, user, debtToCover, 1);
        if (seized == 0) revert NothingSeized();
        _approve(debtAsset, address(pool), 0);
    }

    /// @dev Tries the full repayment once; if Aave reverts (for example a close
    ///      factor cap), retries with 90% of the debt, up to four attempts.
    function _attemptLiquidation(
        address collateralAsset,
        address debtAsset,
        address user,
        uint256 amount,
        uint256 attempt
    ) private returns (uint256 covered, uint256 seized) {
        IFlashLiquidatorEvents(address(this)).emitLiquidationAttempt(user, attempt, amount);
        uint256 debtBefore = IERC20Route(debtAsset).balanceOf(address(this));
        uint256 collateralBefore = IERC20Route(collateralAsset).balanceOf(address(this));
        try pool.liquidationCall(collateralAsset, debtAsset, user, amount, false) {
            covered = _decrease(debtBefore, IERC20Route(debtAsset).balanceOf(address(this)));
            seized = _increase(collateralBefore, IERC20Route(collateralAsset).balanceOf(address(this)));
        } catch (bytes memory reason) {
            if (attempt >= MAX_LIQUIDATION_ATTEMPTS) {
                if (reason.length > 0) {
                    assembly {
                        revert(add(reason, 0x20), mload(reason))
                    }
                }
                revert NothingSeized();
            }
            uint256 scaled = (amount * RETRY_SCALE_NUM) / RETRY_SCALE_DEN;
            if (scaled == 0) revert NothingSeized();
            return _attemptLiquidation(collateralAsset, debtAsset, user, scaled, attempt + 1);
        }
    }

    /// @dev Swaps exactly what the liquidation seized through the owner-approved
    ///      packed path, with the deadline checked again before the swap.
    function _swapPackedPath(Plan memory q, uint256 amountIn, uint256 amountOutMinimum) private {
        if (amountIn == 0) return;
        if (_now() > q.deadline) revert DeadlineExpired();

        bytes32 pathHash = keccak256(q.swapPath);
        if (!allowedPath[pathHash]) revert PathNotAllowed(pathHash);
        if (!swapTargetAllowed[address(router)]) revert SwapTargetNotAllowed(address(router));

        _approve(q.collateralAsset, address(router), amountIn);
        bytes[] memory calls = new bytes[](1);
        calls[0] = abi.encodeCall(
            ISwapRouter02Route.exactInput,
            (ISwapRouter02Route.ExactInputParams({
                path: q.swapPath,
                recipient: address(this),
                amountIn: amountIn,
                amountOutMinimum: amountOutMinimum
            }))
        );
        bytes[] memory results = router.multicall(q.deadline, calls);
        if (results.length != 1) revert BadRoute();
        _approve(q.collateralAsset, address(router), 0);
    }

    // --- Legs -----------------------------------------------------------------
    function _runLegs(Leg[] memory legs, uint256 amountIn, uint256 deadline) private returns (uint256) {
        return _runLegFrom(legs, 0, amountIn, deadline);
    }

    function _runLegFrom(Leg[] memory legs, uint256 index, uint256 current, uint256 deadline)
        private
        returns (uint256)
    {
        if (index == legs.length) return current;
        return _runLegFrom(legs, index + 1, _runLeg(legs, index, current, deadline), deadline);
    }

    function _runLeg(Leg[] memory legs, uint256 index, uint256 current, uint256 deadline)
        private
        returns (uint256)
    {
        Leg memory leg = legs[index];
        if (leg.fee == 0) leg.fee = swapFee;
        uint256 before = IERC20Route(leg.tokenOut).balanceOf(address(this));
        if (leg.kind == LEG_V3) {
            _swapV3(leg, current, deadline);
        } else {
            bytes memory unlockData = abi.encode(leg, current, address(this));
            _setPendingUnlock(keccak256(unlockData));
            bytes memory result = IUniswapV4PoolManagerRoute(poolManager).unlock(unlockData);
            if (result.length != 0) revert BadRoute();
        }
        uint256 afterBalance = IERC20Route(leg.tokenOut).balanceOf(address(this));
        if (afterBalance <= before) revert BadLegs(index);
        uint256 received = afterBalance - before;
        if (received < leg.minOut) revert NotProfitable(received, leg.minOut);
        return received;
    }

    function _swapV3(Leg memory leg, uint256 amountIn, uint256 deadline) private {
        if (!swapTargetAllowed[address(router)]) revert TargetNotAllowed(address(router));
        _approve(leg.tokenIn, address(router), amountIn);
        bytes[] memory calls = new bytes[](1);
        calls[0] = abi.encodeCall(
            ISwapRouter02Route.exactInput,
            (ISwapRouter02Route.ExactInputParams({
                path: abi.encodePacked(leg.tokenIn, leg.fee, leg.tokenOut),
                recipient: address(this),
                amountIn: amountIn,
                amountOutMinimum: leg.minOut
            }))
        );
        bytes[] memory results = router.multicall(deadline, calls);
        if (results.length != 1) revert BadRoute();
        _approve(leg.tokenIn, address(router), 0);
    }

    function _syncAndSettle(address currency, uint256 amount) private {
        IUniswapV4PoolManagerRoute pm = IUniswapV4PoolManagerRoute(poolManager);
        pm.sync(currency);
        _transfer(currency, poolManager, amount);
        uint256 paid = pm.settle();
        if (paid < amount) revert BadRoute();
    }

    // --- Solo and DODO loan shapes --------------------------------------------
    function _soloFlashLoan(address providerAddress, address asset, uint256 amount, bytes memory data) private {
        ISoloMarginRoute solo = ISoloMarginRoute(providerAddress);
        uint256 marketId = _soloMarketId(solo, asset);
        ISoloMarginRoute.Info[] memory accounts = new ISoloMarginRoute.Info[](1);
        accounts[0] = ISoloMarginRoute.Info(address(this), 0);
        ISoloMarginRoute.ActionArgs[] memory actions = new ISoloMarginRoute.ActionArgs[](3);
        actions[0] = _soloAction(1, marketId, false, amount, address(this), "");
        actions[1] = _soloAction(8, 0, false, 0, address(this), data);
        actions[2] = _soloAction(0, marketId, true, amount + 2, address(this), "");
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

    function _dodoFlashLoan(address providerAddress, address asset, uint256 amount, bytes memory data) private {
        IDodoPoolRoute dodo = IDodoPoolRoute(providerAddress);
        uint256 baseAmount = 0;
        uint256 quoteAmount = 0;
        if (dodo._BASE_TOKEN_() == asset) baseAmount = amount;
        else quoteAmount = amount;
        dodo.flashLoan(baseAmount, quoteAmount, address(this), data);
    }
}

/**
 * @title FlashLiquidator
 * @notice The universal liquidator: one contract source for every supported EVM
 *         chain. It liquidates unhealthy Aave V3 positions and executes
 *         flash-loan swap routes through any of the eighteen wired lender
 *         families that exist on its chain, swaps through Uniswap V3 and V4
 *         legs, and sends every unit of profit to the immutable cold owner.
 *
 * ## What is in this contract
 *
 * - `liquidate(Params)` — the live mainnet ABI, unchanged: Balancer V2 flash
 *   loan, Aave liquidation, owner-allowlisted packed V3 path, bps profit floor.
 * - `liquidateRoute(LiquidationRoute)` — Aave liquidation funded by any enabled
 *   provider id 1 to 18, collateral swapped back to the debt asset through one
 *   to four Uniswap V3 or V4 legs, bps floor plus an optional absolute floor.
 * - `execute(Route)` — borrow from any enabled provider, swap through V3/V4
 *   legs, repay, pay the owner; the multi-provider path.
 * - `configureUniversal(ChainSettings)` — the one-time per-chain settings:
 *   Morpho Blue, Uniswap V4 PoolManager, Uniswap V3 factory, wrapped native
 *   token, default fee tier, and the provider ids that exist on this chain.
 * - All admin setters (operator, pause, floor, caps, gas cap, allowlists,
 *   provider enable/disable, rescue while paused) and all eighteen provider
 *   callbacks, which delegate to the immutable `UniversalCallbacks` module to
 *   stay under the EIP-170 runtime size limit.
 *
 * ## Safety properties
 *
 * - Every entry point is keeper-only (owner or operator), non-reentrant, paused-
 *   aware, gas-capped, per-asset capped and deadline-bound.
 * - Every callback checks its provider (or the single active provider recorded
 *   at the door), consumes a one-shot hash of the pending request, re-checks the
 *   pause, and compares the provider's observed loan with the request.
 * - Profit goes only to the immutable cold owner; the operator can choose a
 *   route but can never receive funds.
 * - `rescueToken` and `rescueETH` stay available while paused.
 * - Every failure reverts the whole transaction, including the liquidation.
 */
contract FlashLiquidator is UniversalLiquidatorBase {
    /// @dev The immutable callback module, deployed here so the runtime stays
    ///      under EIP-170. No setter; its code is checked in the constructor.
    UniversalCallbacks private immutable _callbacks;

    constructor(
        address owner_,
        address operator_,
        address vault_,
        address pool_,
        address router_,
        address oracle_,
        uint256 minProfitBps_
    )
        UniversalLiquidatorBase(owner_, operator_, vault_, pool_, router_, oracle_, minProfitBps_)
    {
        _callbacks = new UniversalCallbacks(owner_, operator_, vault_, pool_, router_, oracle_, minProfitBps_);
        if (address(_callbacks).code.length == 0) revert NotInitialised();
    }

    // --- Per-chain configuration (deploy or init, owner-only, once) -----------
    /// @notice Records the per-chain settings. Owner-only and one-time. Providers
    ///         not listed here stay disabled: `execute` and `liquidateRoute`
    ///         refuse them with `ProviderNotEnabled`.
    function configureUniversal(ChainSettings calldata settings) external {
        if (msg.sender != owner) revert NotOwner();
        if (morpho != address(0) || poolManager != address(0) || v3Factory != address(0) || weth != address(0)) {
            revert AlreadyConfigured();
        }
        if (
            settings.morpho == address(0) || settings.poolManager == address(0) || settings.v3Factory == address(0)
                || settings.weth == address(0)
        ) revert ZeroAddress();
        if (
            settings.swapFee != 100 && settings.swapFee != 500 && settings.swapFee != 3000
                && settings.swapFee != 10000
        ) revert DynamicFeeUnsupported(settings.swapFee);
        if (settings.providers.length == 0) revert BadRoute();
        uint8 bad = 0;
        for (uint256 i = 0; i < settings.providers.length; i++) {
            uint8 id = settings.providers[i];
            if (id < PROVIDER_AAVE || id > PROVIDER_FLUID) {
                if (bad == 0) bad = id;
            }
        }
        if (bad != 0) revert UnknownProvider(bad);

        morpho = settings.morpho;
        poolManager = settings.poolManager;
        v3Factory = settings.v3Factory;
        weth = settings.weth;
        swapFee = settings.swapFee;
        // A V4 leg needs the PoolManager on the same target allowlist.
        swapTargetAllowed[settings.poolManager] = true;
        for (uint256 i = 0; i < settings.providers.length; i++) {
            uint8 id = settings.providers[i];
            providerEnabled[id] = true;
            emit ProviderEnabledChanged(id, true);
        }
        emit Configured(settings.morpho, settings.poolManager, settings.v3Factory, settings.weth, settings.swapFee);
    }

    /// @notice Owner-only: enable or disable one provider id on this chain.
    function setProviderEnabled(uint8 provider, bool enabled) external {
        if (msg.sender != owner) revert NotOwner();
        if (provider < PROVIDER_AAVE || provider > PROVIDER_FLUID) revert UnknownProvider(provider);
        providerEnabled[provider] = enabled;
        emit ProviderEnabledChanged(provider, enabled);
    }

    // --- Entry points ---------------------------------------------------------
    /// @dev Refuses a borrower whose health factor is 1.00 or above before any
    ///      other read or check. A lost race on a position that was just
    ///      repaired then costs only this small failed-call gas, not a flash
    ///      loan or a swap path. Health factor is 1e18 scaled.
    function _requireLiquidatable(address user) internal view {
        (bool ok, bytes memory data) =
            address(pool).staticcall(abi.encodeCall(IAavePoolRoute.getUserAccountData, (user)));
        if (!ok || data.length < 192) revert HealthReadFailed();
        uint256 healthFactor;
        assembly {
            healthFactor := mload(add(data, 0xc0))
        }
        if (healthFactor >= 1e18) revert BorrowerHealthy(user, healthFactor);
    }

    /// @notice Legacy entry point (the live mainnet ABI). Requests the Balancer
    ///         V2 flash loan; everything else happens in the callback.
    function liquidate(Params calldata p) external nonReentrant onlyKeeper {
        _requireLiquidatable(p.user);
        if (paused) revert Paused();
        if (_now() > p.deadline) revert DeadlineExpired();
        _checkGas();
        if (p.debtToCover == 0) revert BadRoute();
        uint256 cap = maxLoan[p.debtAsset];
        if (cap == 0) revert CapUnset(p.debtAsset);
        if (p.debtToCover > cap) revert AboveTradeCap(p.debtToCover, cap);

        bytes memory data = abi.encode(p);
        pending = keccak256(data);
        _setPendingKind(KIND_LEGACY);
        _activeProvider = address(vault);
        emit PendingChanged(pending);
        emit ActiveProviderChanged(address(vault));

        address[] memory tokens = new address[](1);
        tokens[0] = p.debtAsset;
        uint256[] memory amounts = new uint256[](1);
        amounts[0] = p.debtToCover;
        vault.flashLoan(address(this), tokens, amounts, data);
        _payPendingBribe();

        // The callback consumes the binding. A Vault that returned without
        // calling back would otherwise leave a live hash behind.
        if (pending != bytes32(0)) revert NotPending();
        if (_activeProvider != address(0)) revert NotPending();
    }

    /// @notice Aave liquidation funded by any enabled provider, with the seized
    ///         collateral swapped back to the debt asset through V3/V4 legs.
    function liquidateRoute(LiquidationRoute calldata r) external nonReentrant onlyKeeper {
        _liquidateRoute(r);
    }

    /// @notice Many liquidations in one transaction. Each route is validated and
    ///         settled in order; one failure reverts the whole batch.
    function liquidateBatch(LiquidationRoute[] calldata routes) external nonReentrant onlyKeeper {
        if (routes.length == 0) revert BadRoute();
        if (routes.length > MAX_BATCH) revert TooManyLiquidations(routes.length);
        _liquidateBatch(routes, 0);
    }

    function _liquidateBatch(LiquidationRoute[] calldata routes, uint256 index) internal {
        _liquidateRoute(routes[index]);
        if (index + 1 < routes.length) _liquidateBatch(routes, index + 1);
    }

    function _liquidateRoute(LiquidationRoute calldata r) internal {
        _requireLiquidatable(r.user);
        if (paused) revert Paused();
        if (_now() > r.deadline) revert DeadlineExpired();
        _checkGas();
        if (r.debtToCover == 0) revert BadRoute();
        if (r.legs.length == 0) revert BadLegs(0);
        if (r.legs.length > MAX_LEGS) revert TooManyLegs(r.legs.length);

        _validateProvider(r.provider, r.providerAddress, r.debtAsset);
        _validateLegs(r.legs, 0, r.collateralAsset, r.debtAsset);
        _checkProviderSize(r.provider, r.providerAddress, r.debtAsset, r.debtToCover);

        uint256 cap = maxLoan[r.debtAsset];
        if (cap == 0) revert CapUnset(r.debtAsset);
        if (r.debtToCover > cap) revert AboveTradeCap(r.debtToCover, cap);

        bytes memory data = abi.encode(r);
        pending = keccak256(data);
        _setPendingKind(KIND_LIQUIDATION);
        address provider = _providerOf(r.provider, r.providerAddress);
        _activeProvider = provider;
        IFlashLiquidatorEvents(address(this)).emitPendingChanged(pending);
        IFlashLiquidatorEvents(address(this)).emitActiveProviderChanged(provider);

        _borrow(r.provider, r.providerAddress, r.debtAsset, r.debtToCover, data);
        _payPendingBribe();

        // The callback cleared `_activeProvider`, so revoke against the provider
        // itself, not the cleared slot.
        if (_pulls(r.provider)) _approve(r.debtAsset, provider, 0);
        if (pending != bytes32(0)) revert NotPending();
        if (_activeProvider != address(0)) revert NotPending();
    }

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
        _checkProviderSize(route.provider, route.providerAddress, route.asset, route.amount);

        uint256 cap = maxLoan[route.asset];
        if (cap == 0) revert CapUnset(route.asset);
        if (route.amount > cap) revert AboveTradeCap(route.amount, cap);

        bytes memory data = abi.encode(route);
        pending = keccak256(data);
        _setPendingKind(KIND_ROUTE);
        address provider = _providerOf(route.provider, route.providerAddress);
        _activeProvider = provider;
        emit PendingChanged(pending);
        emit ActiveProviderChanged(provider);

        _borrow(route.provider, route.providerAddress, route.asset, route.amount, data);
        _payPendingBribe();

        // Every puller has taken its allowance by now. The callback cleared
        // `_activeProvider`, so revoke against the provider itself.
        if (_pulls(route.provider)) _approve(route.asset, provider, 0);

        // The callback consumes the binding and clears the active provider. If
        // the provider returned without calling back, revert.
        if (pending != bytes32(0)) revert NotPending();
        if (_activeProvider != address(0)) revert NotPending();
    }

    // --- Admin ----------------------------------------------------------------
    /// @notice Sets the hot keeper key. Owner-only; zero revokes liquidation rights.
    function setOperator(address operator_) external {
        if (msg.sender != owner) revert NotOwner();
        if (operator_ == address(0)) {
            operator = address(0);
            emit OperatorChanged(address(0));
            return;
        }
        if (operator_ == owner) revert BadRoles();
        operator = operator_;
        emit OperatorChanged(operator_);
    }

    /// @notice Owner-only: share of WETH liquidation profit paid to block.coinbase, max 20%.
    function setCoinbaseBribeBps(uint16 bps) external {
        if (msg.sender != owner) revert NotOwner();
        if (bps > 2_000) revert BadBribeBps(bps);
        coinbaseBribeBps = bps;
        emit CoinbaseBribeBpsChanged(bps);
    }

    /// @notice Owner-only circuit breaker. Paused stops every entry point.
    function setPaused(bool paused_) external {
        if (msg.sender != owner) revert NotOwner();
        paused = paused_;
        emit PausedChanged(paused_);
    }

    /// @notice Owner-only profit floor, in basis points of the debt repaid.
    function setMinProfitBps(uint256 minProfitBps_) external {
        if (msg.sender != owner) revert NotOwner();
        if (minProfitBps_ > 10_000) revert BadBps();
        minProfitBps = minProfitBps_;
        emit MinProfitBpsChanged(minProfitBps_);
    }

    /// @notice Owner-only: allow or revoke one packed swap path (legacy path).
    function setPathAllowed(bytes calldata path, bool allowed) external {
        if (msg.sender != owner) revert NotOwner();
        bytes32 pathHash = keccak256(path);
        allowedPath[pathHash] = allowed;
        emit PathAllowedChanged(pathHash, allowed);
    }

    /// @notice Owner-only: allow or revoke a contract the swap may call. Updates
    ///         both the legacy path allowlist and the route-leg allowlist.
    function setSwapTarget(address target, bool allowed) external {
        if (msg.sender != owner) revert NotOwner();
        if (target == address(0)) revert ZeroAddress();
        swapTargetAllowed[target] = allowed;
        emit SwapTargetAllowedChanged(target, allowed);
    }

    /// @notice Owner-only: set the largest debt one entry may cover or borrow.
    function setMaxLoan(address asset, uint256 cap) external {
        if (msg.sender != owner) revert NotOwner();
        if (asset == address(0)) revert ZeroAddress();
        if (asset.code.length == 0) revert ProviderHasNoCode(asset);
        maxLoan[asset] = cap;
        emit MaxLoanChanged(asset, cap);
    }

    /// @notice Owner-only: set the gas-price cap. Zero disables every entry.
    function setMaxGasPrice(uint256 maxGasPrice_) external {
        if (msg.sender != owner) revert NotOwner();
        maxGasPrice = maxGasPrice_;
        emit MaxGasPriceChanged(maxGasPrice_);
    }

    /// @notice Owner-only: allow or revoke a Uniswap V3 pool, for a leg or a loan.
    function setAllowedPool(address pool_, bool allowed) external {
        if (msg.sender != owner) revert NotOwner();
        if (pool_ == address(0)) revert ZeroAddress();
        allowedPool[pool_] = allowed;
        emit AllowedPoolChanged(pool_, allowed);
    }

    /// @notice Owner-only: allow or revoke one Uniswap V4 pool key.
    function setAllowedV4Pool(bytes32 keyHash, bool allowed) external {
        if (msg.sender != owner) revert NotOwner();
        allowedV4Pool[keyHash] = allowed;
        emit AllowedV4PoolChanged(keyHash, allowed);
    }

    /// @dev The hash a V4 leg is allowlisted by; fee 0 resolves to `swapFee`.
    function v4KeyHash(Leg calldata leg) external view returns (bytes32) {
        Leg memory copy = leg;
        if (copy.fee == 0) copy.fee = swapFee;
        return _v4KeyHash(copy);
    }

    /// @notice Owner-only: record a V2 pair's fee in basis points (1 to 1000).
    function setV2Fee(address pair, uint16 bps) external {
        if (msg.sender != owner) revert NotOwner();
        if (bps == 0 || bps > 1_000) revert BadV2Fee(bps);
        if (pair.code.length == 0) revert ProviderHasNoCode(pair);
        v2FeeBps[pair] = bps;
        emit V2FeeChanged(pair, bps);
    }

    /// @notice Returns tokens stranded in this contract. Works while paused.
    function rescueToken(address token, address to, uint256 amount) external nonReentrant {
        if (msg.sender != owner) revert NotOwner();
        if (token == address(0) || to == address(0)) revert ZeroAddress();
        emit Rescued(token, to, amount);
        _transfer(token, to, amount);
    }

    receive() external payable {}

    /// @notice Returns native ETH forced into this contract. Works while paused.
    function rescueETH(address to, uint256 amount) external nonReentrant {
        if (msg.sender != owner) revert NotOwner();
        if (to == address(0)) revert ZeroAddress();
        if (amount == 0 || amount > address(this).balance) revert NothingToRescue();
        emit Rescued(address(0), to, amount);
        (bool ok,) = to.call{value: amount}("");
        if (!ok) revert EthTransferFailed();
    }

    /// @notice Emits the public `Liquidated` log. Called only by this contract.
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

    /// @notice Emits the public `RouteExecuted` log. Called only by this contract.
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

    /// @notice Emits the public `CoinbaseBribePaid` log. Called only by this contract.
    function emitCoinbaseBribePaid(address coinbase, uint256 amount) external {
        if (msg.sender != address(this)) revert NotSelf();
        emit CoinbaseBribePaid(coinbase, amount);
    }

    /// @notice Emits the public `LiquidationAttempt` log. Called only by this contract.
    function emitLiquidationAttempt(address user, uint256 attempt, uint256 amount) external {
        if (msg.sender != address(this)) revert NotSelf();
        emit LiquidationAttempt(user, attempt, amount);
    }

    /// @notice Emits the public `PendingChanged` log. Called only by this contract.
    function emitPendingChanged(bytes32 pendingHash) external {
        if (msg.sender != address(this)) revert NotSelf();
        emit PendingChanged(pendingHash);
    }

    /// @notice Emits the public `ActiveProviderChanged` log. Called only by this contract.
    function emitActiveProviderChanged(address provider) external {
        if (msg.sender != address(this)) revert NotSelf();
        emit ActiveProviderChanged(provider);
    }

    // --- Provider callbacks (delegate to the immutable module) ----------------
    /// @dev Copies the calldata, delegate-calls the immutable callback module,
    ///      and returns its result. Storage is the liquidator's own; the module
    ///      cannot do anything the liquidator could not.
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

    /// @dev Delegate-calls the module with a memory payload and returns its
    ///      result; a revert is bubbled unchanged.
    function _delegateWith(bytes memory payload) private returns (bytes memory result) {
        address target = address(_callbacks);
        assembly {
            let ptr := mload(0x40)
            let ok := delegatecall(gas(), target, add(payload, 32), mload(payload), 0, 0)
            let size := returndatasize()
            returndatacopy(ptr, 0, size)
            mstore(0x40, add(ptr, and(add(add(size, 63), 31), not(31))))
            if iszero(ok) { revert(ptr, size) }
            mstore(ptr, size)
            result := ptr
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
        _validateProvider(route.provider, route.providerAddress, route.asset);
        _validateLegs(route.legs, 0, route.asset, route.asset);
    }

    /// @dev Shared provider checks for `execute` and `liquidateRoute`.
    function _validateProvider(uint8 provider, address providerAddress, address asset) private view {
        if (provider < PROVIDER_AAVE || provider > PROVIDER_FLUID) revert UnknownProvider(provider);
        if (!providerEnabled[provider]) revert ProviderNotEnabled(provider);
        _checkProviderAddress(provider, providerAddress);
        if (provider == PROVIDER_UNISWAP_V3 || provider == PROVIDER_PANCAKE_V3) {
            address token0 = IUniswapV3PoolRoute(providerAddress).token0();
            address token1 = IUniswapV3PoolRoute(providerAddress).token1();
            if (asset != token0 && asset != token1) revert AssetNotOffered(asset);
            // A Uniswap V3 pool must come from the factory; a PancakeSwap V3 pool
            // is checked by the owner's pool allowlist (its factory is another).
            if (
                provider == PROVIDER_UNISWAP_V3
                    && IUniswapV3PoolRoute(providerAddress).factory() != v3Factory
            ) revert BadPool(providerAddress);
            if (!allowedPool[providerAddress]) revert PoolNotAllowed(providerAddress);
        }
        if (provider == PROVIDER_UNISWAP_V2 || provider == PROVIDER_PANCAKE_V2) {
            address token0 = IUniswapV2PairRoute(providerAddress).token0();
            address token1 = IUniswapV2PairRoute(providerAddress).token1();
            if (asset != token0 && asset != token1) revert AssetNotOffered(asset);
        }
        if (provider == PROVIDER_DODO) {
            address base = IDodoPoolRoute(providerAddress)._BASE_TOKEN_();
            address quote = IDodoPoolRoute(providerAddress)._QUOTE_TOKEN_();
            if (asset != base && asset != quote) revert AssetNotOffered(asset);
        }
    }

    function _validateLegs(Leg[] calldata legs, uint256 index, address cursor, address endAsset) private view {
        if (index == legs.length) {
            if (cursor != endAsset) revert BadRoute();
            return;
        }
        address next = _validateLeg(legs[index], index, cursor);
        _validateLegs(legs, index + 1, next, endAsset);
    }

    function _validateLeg(Leg calldata legCalldata, uint256 index, address cursor)
        private
        view
        returns (address)
    {
        Leg memory leg = legCalldata;
        // Fee 0 means "use this chain's default tier", recorded at configure time.
        if (leg.fee == 0) leg.fee = swapFee;
        if (leg.tokenIn != cursor) revert BadLegs(index);
        if (leg.tokenOut == leg.tokenIn) revert BadLegs(index);
        if (leg.kind == LEG_V3) {
            if (leg.pool == address(0)) revert BadPool(leg.pool);
            if (leg.fee == DYNAMIC_FEE) revert DynamicFeeUnsupported(leg.fee);
            if (leg.fee != 100 && leg.fee != 500 && leg.fee != 3000 && leg.fee != 10000) {
                revert DynamicFeeUnsupported(leg.fee);
            }
            if (IUniswapV3FactoryRoute(v3Factory).getPool(leg.tokenIn, leg.tokenOut, leg.fee) != leg.pool) {
                revert BadPool(leg.pool);
            }
            if (!allowedPool[leg.pool]) revert PoolNotAllowed(leg.pool);
        } else if (leg.kind == LEG_V4) {
            if (leg.hooks != address(0)) revert UnsupportedHook(leg.hooks);
            if (leg.fee == DYNAMIC_FEE) revert DynamicFeeUnsupported(leg.fee);
            if (leg.sqrtPriceLimitX96 == 0) revert BadLegs(index);
            if (!swapTargetAllowed[poolManager]) revert TargetNotAllowed(poolManager);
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
    function _checkProviderSize(uint8 p, address providerAddress, address asset, uint256 amount) private view {
        uint256 available;
        // The Fluid/Instadapp aggregator holds no tokens of its own: it borrows
        // from its underlying routes. A size read there would refuse a valid
        // lender, so the aggregator's own validation decides.
        if (p == PROVIDER_FLUID) return;
        if (p == PROVIDER_DSS_FLASH) {
            // DssFlash mints DAI through the Vat; its token balance is not its
            // capacity. `maxFlashLoan` is the lender's own size answer.
            (bool ok, bytes memory res) =
                providerAddress.staticcall(abi.encodeWithSignature("maxFlashLoan(address)", asset));
            if (!ok || res.length < 32) return;
            available = abi.decode(res, (uint256));
        } else if (p == PROVIDER_AAVE || p == PROVIDER_AAVE_BATCH) {
            IAavePoolRoute.ReserveData memory reserve = pool.getReserveData(asset);
            if (reserve.aTokenAddress == address(0)) revert AssetNotOffered(asset);
            available = IERC20Route(asset).balanceOf(reserve.aTokenAddress);
        } else if (p == PROVIDER_SPARK) {
            // Spark holds no liquidity in the Pool itself; the aToken does.
            IAavePoolRoute.ReserveData memory reserve =
                IAavePoolRoute(providerAddress).getReserveData(asset);
            if (reserve.aTokenAddress == address(0)) revert AssetNotOffered(asset);
            available = IERC20Route(asset).balanceOf(reserve.aTokenAddress);
        } else if (p == PROVIDER_BALANCER) {
            available = IERC20Route(asset).balanceOf(address(vault));
        } else if (p == PROVIDER_MORPHO) {
            available = IERC20Route(asset).balanceOf(morpho);
        } else if (p == PROVIDER_UNISWAP_V4) {
            available = IERC20Route(asset).balanceOf(poolManager);
        } else {
            available = IERC20Route(asset).balanceOf(providerAddress);
        }
        if (available == 0) revert AssetNotOffered(asset);
        if (amount > available) revert AmountAboveProviderSize(amount, available);
    }

    function _checkProviderAddress(uint8 provider, address providerAddress) private view {
        address expected = _providerOf(provider, providerAddress);
        bool isFixed = provider <= PROVIDER_MORPHO || provider == PROVIDER_AAVE_BATCH
            || provider == PROVIDER_UNISWAP_V4;
        if (isFixed) {
            if (providerAddress != address(0) && providerAddress != expected) {
                revert ProviderMismatch(provider, providerAddress);
            }
        } else if (providerAddress == address(0)) {
            revert ZeroAddress();
        }
        if (expected.code.length == 0) revert ProviderHasNoCode(expected);
    }

    // --- Loan requests --------------------------------------------------------
    /// @dev Runs the shared loan dispatcher in the callback module through
    ///      delegatecall, so the front door stays under the EIP-170 limit.
    function _borrow(uint8 provider, address providerAddress, address asset, uint256 amount, bytes memory data)
        private
    {
        bytes memory result = _delegateWith(
            abi.encodeWithSelector(UniversalCallbacks.borrow.selector, provider, providerAddress, asset, amount, data)
        );
        if (result.length != 0) revert BadRoute();
    }
}
