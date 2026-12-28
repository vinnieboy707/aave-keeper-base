// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title UniversalExecutor
/// @notice The one send target per chain. One entry call runs a whole plan in one
///         transaction: borrow from an owner-registered flash lender, optionally
///         liquidate an Aave V3 account, run swap or arbitrage legs through the
///         allowlisted router, repay the lender and send profit to the owner.
/// @dev The contract is chain-neutral: the same source deploys on Ethereum
///      mainnet, Base and Arbitrum One with that chain's own addresses. Every
///      external target call is gated by an owner-set (target, selector) pair.
///      Every refusal reverts the whole transaction; there is no silent path.

interface IERC20U {
    function balanceOf(address account) external view returns (uint256);
    function decimals() external view returns (uint8);
    function approve(address spender, uint256 amount) external returns (bool);
    function transfer(address to, uint256 amount) external returns (bool);
}

interface IAavePoolU {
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

    function flashLoanSimple(address receiver, address asset, uint256 amount, bytes calldata params, uint16 referralCode)
        external;
    function getReserveData(address asset) external view returns (ReserveData memory);
    function liquidationCall(
        address collateralAsset,
        address debtAsset,
        address user,
        uint256 debtToCover,
        bool receiveAToken
    ) external;
}

interface IBalancerVaultU {
    function flashLoan(address recipient, address[] calldata tokens, uint256[] calldata amounts, bytes calldata data)
        external;
}

interface IMorphoU {
    function flashLoan(address asset, uint256 assets, bytes calldata data) external;
}

interface IV3PoolU {
    function flash(address recipient, uint256 amount0, uint256 amount1, bytes calldata data) external;
    function token0() external view returns (address);
    function token1() external view returns (address);
}

interface IV2PairU {
    function swap(uint256 amount0Out, uint256 amount1Out, address to, bytes calldata data) external;
    function token0() external view returns (address);
    function token1() external view returns (address);
}

interface IERC3156U {
    function flashLoan(address receiver, address token, uint256 amount, bytes calldata data) external returns (bool);
}

interface IEulerU {
    function flashLoan(uint256 amount, bytes calldata data) external;
}

interface ISparkU {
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

interface IRouterU {
    struct ExactInputParams {
        bytes path;
        address recipient;
        uint256 amountIn;
        uint256 amountOutMinimum;
    }

    function exactInput(ExactInputParams calldata params) external payable returns (uint256 amountOut);
    function multicall(uint256 deadline, bytes[] calldata data) external payable returns (bytes[] memory results);
}

interface IOracleU {
    function getAssetPrice(address asset) external view returns (uint256);
}

contract UniversalExecutor {
    error NotOwner();
    error NotOperator();
    error Paused();
    error ZeroAddress();
    error BadRoles();
    error BadBps();
    error DeadlineExpired();
    error UnknownProvider(uint8 provider);
    error UnsupportedProvider(uint8 provider);
    error ProviderNotRegistered(uint8 provider);
    error NoLender(address asset, uint256 amount);
    error ProviderHasNoCode(address provider);
    error BadRoute();
    error BadLegs(uint256 index);
    error CapUnset(address asset);
    error AboveTradeCap(uint256 requested, uint256 cap);
    error CallNotAllowed(address target, bytes4 selector);
    error NotProvider(address caller);
    error NotPending();
    error NotProfitable(uint256 available, uint256 required);
    error BadPrice();
    error BadDecimals();
    error ApproveFailed();
    error TransferFailed();
    error BadV2Fee(uint16 bps);

    event PlanExecuted(
        uint8 indexed provider,
        address indexed asset,
        uint256 borrowed,
        uint256 flashFee,
        uint256 returned,
        uint256 profit,
        bool liquidated
    );
    event LenderSet(uint8 indexed provider, address indexed lender, uint16 feeBps);
    event CallSet(address indexed target, bytes4 indexed selector, bool allowed);
    event ActiveProviderChanged(address indexed provider);
    event OperatorChanged(address indexed operator);
    event PausedChanged(bool paused);
    event Rescued(address indexed token, address indexed to, uint256 amount);
    event MaxLoanChanged(address indexed asset, uint256 cap);
    event V2FeeChanged(address indexed pair, uint16 bps);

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

    uint256 public constant MAX_LEGS = 6;

    address public immutable owner;
    address public immutable aavePool;
    address public immutable router;
    address public immutable oracle;
    /// @notice Minimum profit in bps of the borrowed amount, fixed at deploy.
    uint256 public immutable profitFloorBps;
    address public operator;
    bool public paused;

    /// @notice Owner-set flash lender registry: provider id -> lender address and fee.
    mapping(uint8 => address) public lenders;
    mapping(uint8 => uint16) public lenderFeeBps;
    /// @notice Owner-set per-pair fee for Uniswap V2 flash loans.
    mapping(address => uint16) public v2FeeBps;
    /// @notice Owner-set (target, selector) allowlist for every external call.
    mapping(address => mapping(bytes4 => bool)) public allowedCall;
    /// @notice Owner-set per-asset cap on one plan's borrowed amount.
    mapping(address => uint256) public maxLoan;

    struct Liq {
        bool active;
        address collateral;
        address user;
        uint256 debtToCover;
        bool receiveAToken;
    }

    struct Leg {
        address tokenIn;
        address tokenOut;
        uint24 fee;
    }

    struct Plan {
        uint8 provider;
        address asset;
        uint256 amount;
        uint256 minOut;
        uint256 minProfitUsd;
        uint256 deadline;
        Liq liq;
        Leg[] legs;
    }

    bytes32 public pending;
    address private _activeProvider;

    constructor(address owner_, address operator_, address aavePool_, address router_, address oracle_, uint256 bps) {
        if (
            owner_ == address(0) || operator_ == address(0) || aavePool_ == address(0) || router_ == address(0)
                || oracle_ == address(0)
        ) {
            revert ZeroAddress();
        }
        if (operator_ == owner_) revert BadRoles();
        if (bps > 10_000) revert BadBps();
        owner = owner_;
        operator = operator_;
        aavePool = aavePool_;
        router = router_;
        oracle = oracle_;
        profitFloorBps = bps;
        // The router selector is seeded from the constructor; the owner may revoke it.
        allowedCall[router_][IRouterU.multicall.selector] = true;
    }

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    modifier onlyKeeper() {
        if (msg.sender != owner && msg.sender != operator) revert NotOperator();
        _;
    }

    function setOperator(address operator_) external onlyOwner {
        if (operator_ == address(0)) revert ZeroAddress();
        if (operator_ == owner) revert BadRoles();
        operator = operator_;
        emit OperatorChanged(operator_);
    }

    function setPaused(bool paused_) external onlyOwner {
        paused = paused_;
        emit PausedChanged(paused_);
    }

    function setLender(uint8 provider, address lender, uint16 feeBps) external onlyOwner {
        if (provider < PROVIDER_AAVE || provider > PROVIDER_DSS_FLASH) revert UnknownProvider(provider);
        if (provider == PROVIDER_SOLO) revert UnsupportedProvider(provider);
        if (lender == address(0)) revert ZeroAddress();
        if (lender.code.length == 0) revert ProviderHasNoCode(lender);
        if (feeBps > 10_000) revert BadBps();
        lenders[provider] = lender;
        lenderFeeBps[provider] = feeBps;
        emit LenderSet(provider, lender, feeBps);
    }

    function setAllowedCall(address target, bytes4 selector, bool allowed) external onlyOwner {
        if (target == address(0)) revert ZeroAddress();
        allowedCall[target][selector] = allowed;
        emit CallSet(target, selector, allowed);
    }

    function setMaxLoan(address asset, uint256 cap) external onlyOwner {
        if (asset == address(0)) revert ZeroAddress();
        maxLoan[asset] = cap;
        emit MaxLoanChanged(asset, cap);
    }

    function setV2Fee(address pair, uint16 bps) external onlyOwner {
        if (bps == 0 || bps > 1_000) revert BadV2Fee(bps);
        if (pair.code.length == 0) revert ProviderHasNoCode(pair);
        v2FeeBps[pair] = bps;
        emit V2FeeChanged(pair, bps);
    }

    function rescueToken(address token, address to, uint256 amount) external onlyOwner {
        if (token == address(0) || to == address(0)) revert ZeroAddress();
        emit Rescued(token, to, amount);
        _transfer(token, to, amount);
    }

    /// @notice Picks the cheapest registered lender that holds enough of asset.
    /// @return best provider id, 0 when no registered lender can fill the loan.
    function chooseLender(address asset, uint256 amount) public view returns (uint8 best, uint256 bestFee) {
        return _chooseLender(asset, amount, PROVIDER_AAVE, 0, type(uint256).max);
    }

    function _chooseLender(address asset, uint256 amount, uint8 p, uint8 best, uint256 bestFee)
        private
        view
        returns (uint8, uint256)
    {
        if (p > PROVIDER_DSS_FLASH) return (best, bestFee);
        if (p != PROVIDER_SOLO) {
            address lender = lenders[p];
            if (lender != address(0) && lender.code.length > 0) {
                uint256 fee = lenderFeeBps[p];
                if (fee < bestFee && _available(p, lender, asset) >= amount) {
                    best = p;
                    bestFee = fee;
                }
            }
        }
        return _chooseLender(asset, amount, p + 1, best, bestFee);
    }

    function _available(uint8 provider, address lender, address asset) private view returns (uint256) {
        if (provider == PROVIDER_AAVE) {
            IAavePoolU.ReserveData memory reserve = IAavePoolU(lender).getReserveData(asset);
            if (reserve.aTokenAddress == address(0)) return 0;
            return IERC20U(asset).balanceOf(reserve.aTokenAddress);
        }
        return IERC20U(asset).balanceOf(lender);
    }

    /// @notice The one entry call. A plan runs wholly in this transaction.
    function executePlan(Plan calldata input) external onlyKeeper {
        if (paused) revert Paused();
        if (_now() > input.deadline) revert DeadlineExpired();
        if (input.amount == 0) revert BadRoute();
        if (input.legs.length > MAX_LEGS) revert BadLegs(input.legs.length);

        Plan memory plan = input;
        if (plan.provider == 0) {
            (uint8 chosen,) = chooseLender(plan.asset, plan.amount);
            if (chosen == 0) revert NoLender(plan.asset, plan.amount);
            plan.provider = chosen;
        }
        address lender = lenders[plan.provider];
        if (lender == address(0)) revert ProviderNotRegistered(plan.provider);
        if (lender.code.length == 0) revert ProviderHasNoCode(lender);
        if (plan.provider == PROVIDER_SOLO) revert UnsupportedProvider(plan.provider);
        if (_available(plan.provider, lender, plan.asset) < plan.amount) revert NoLender(plan.asset, plan.amount);

        uint256 cap = maxLoan[plan.asset];
        if (cap == 0) revert CapUnset(plan.asset);
        if (plan.amount > cap) revert AboveTradeCap(plan.amount, cap);

        _validate(plan);

        bytes memory data = abi.encode(plan);
        pending = keccak256(data);
        _activeProvider = lender;
        emit ActiveProviderChanged(lender);

        if (plan.provider == PROVIDER_AAVE) {
            IAavePoolU(lender).flashLoanSimple(address(this), plan.asset, plan.amount, data, 0);
        } else if (plan.provider == PROVIDER_BALANCER) {
            address[] memory tokens = new address[](1);
            tokens[0] = plan.asset;
            uint256[] memory amounts = new uint256[](1);
            amounts[0] = plan.amount;
            IBalancerVaultU(lender).flashLoan(address(this), tokens, amounts, data);
        } else if (plan.provider == PROVIDER_MORPHO) {
            IMorphoU(lender).flashLoan(plan.asset, plan.amount, data);
        } else if (plan.provider == PROVIDER_UNISWAP_V3) {
            (uint256 a0, uint256 a1) = _side(lender, plan.asset, plan.amount);
            IV3PoolU(lender).flash(address(this), a0, a1, data);
        } else if (plan.provider == PROVIDER_EULER) {
            IEulerU(lender).flashLoan(plan.amount, data);
        } else if (plan.provider == PROVIDER_COMPOUND || plan.provider == PROVIDER_EQUALIZER) {
            if (!IERC3156U(lender).flashLoan(address(this), plan.asset, plan.amount, data)) revert BadRoute();
        } else if (plan.provider == PROVIDER_SPARK) {
            address[] memory assets = new address[](1);
            assets[0] = plan.asset;
            uint256[] memory amounts = new uint256[](1);
            amounts[0] = plan.amount;
            uint256[] memory modes = new uint256[](1);
            modes[0] = 0;
            ISparkU(lender).flashLoan(address(this), assets, amounts, modes, address(this), data, 0);
        } else if (plan.provider == PROVIDER_UNISWAP_V2) {
            (uint256 a0, uint256 a1) = _side(lender, plan.asset, plan.amount);
            IV2PairU(lender).swap(a0, a1, address(this), data);
        } else if (plan.provider == PROVIDER_DSS_FLASH) {
            if (!IERC3156U(lender).flashLoan(address(this), plan.asset, plan.amount, data)) revert BadRoute();
        } else {
            revert UnsupportedProvider(plan.provider);
        }

        // The lender must have called back and consumed the one-shot binding.
        if (pending != bytes32(0) || _activeProvider != address(0)) revert NotPending();
        if (_pulls(plan.provider)) _approve(plan.asset, lender, 0);
    }

    // --- Provider callbacks: one per lender signature -------------------------
    function executeOperation(address asset, uint256 amount, uint256 premium, address initiator, bytes calldata params)
        external
        returns (bool)
    {
        _onlyActive();
        if (initiator != address(this)) revert NotPending();
        Plan memory plan = _consume(params);
        if (plan.provider != PROVIDER_AAVE) revert NotProvider(msg.sender);
        if (asset != plan.asset || amount != plan.amount) revert BadRoute();
        _settle(plan, amount, premium);
        return true;
    }

    function executeOperation(
        address[] calldata assets,
        uint256[] calldata amounts,
        uint256[] calldata premiums,
        address initiator,
        bytes calldata params
    ) external returns (bool) {
        _onlyActive();
        if (initiator != address(this)) revert NotPending();
        Plan memory plan = _consume(params);
        if (plan.provider != PROVIDER_SPARK) revert NotProvider(msg.sender);
        if (assets.length != 1 || amounts.length != 1 || premiums.length != 1) revert BadRoute();
        if (assets[0] != plan.asset || amounts[0] != plan.amount) revert BadRoute();
        _settle(plan, amounts[0], premiums[0]);
        return true;
    }

    function receiveFlashLoan(
        address[] calldata,
        uint256[] calldata amounts,
        uint256[] calldata feeAmounts,
        bytes calldata data
    ) external {
        _onlyActive();
        Plan memory plan = _consume(data);
        if (plan.provider != PROVIDER_BALANCER) revert NotProvider(msg.sender);
        if (amounts.length != 1 || feeAmounts.length != 1) revert BadRoute();
        if (amounts[0] != plan.amount) revert BadRoute();
        _settle(plan, amounts[0], feeAmounts[0]);
    }

    function onMorphoFlashLoan(uint256 assets, bytes calldata data) external {
        _onlyActive();
        Plan memory plan = _consume(data);
        if (plan.provider != PROVIDER_MORPHO) revert NotProvider(msg.sender);
        if (assets != plan.amount) revert BadRoute();
        _settle(plan, assets, 0);
    }

    function uniswapV3FlashCallback(uint256 fee0, uint256 fee1, bytes calldata data) external {
        _onlyActive();
        Plan memory plan = _consume(data);
        if (plan.provider != PROVIDER_UNISWAP_V3) revert NotProvider(msg.sender);
        uint256 fee = plan.asset == IV3PoolU(msg.sender).token0() ? fee0 : fee1;
        _settle(plan, plan.amount, fee);
    }

    function onFlashLoan(address initiator, address token, uint256 amount, uint256 fee, bytes calldata data)
        external
        returns (bytes32)
    {
        _onlyActive();
        Plan memory plan = _consume(data);
        uint8 p = plan.provider;
        if (p != PROVIDER_COMPOUND && p != PROVIDER_EQUALIZER && p != PROVIDER_DSS_FLASH) {
            revert NotProvider(msg.sender);
        }
        // Every ERC-3156 lender, DssFlash included, must pass this contract as
        // the initiator (the m373 rule the canonical contract also enforces).
        if (initiator != address(this)) revert NotPending();
        if (token != plan.asset || amount != plan.amount) revert BadRoute();
        _settle(plan, amount, fee);
        return keccak256("ERC3156FlashBorrower.onFlashLoan");
    }

    function onFlashLoan(bytes calldata data) external {
        _onlyActive();
        Plan memory plan = _consume(data);
        if (plan.provider != PROVIDER_EULER) revert NotProvider(msg.sender);
        _settle(plan, plan.amount, 0);
    }

    function uniswapV2Call(address sender, uint256 amount0, uint256 amount1, bytes calldata data) external {
        _onlyActive();
        Plan memory plan = _consume(data);
        if (plan.provider != PROVIDER_UNISWAP_V2) revert NotProvider(msg.sender);
        uint256 borrowed = amount0 > 0 ? amount0 : amount1;
        if (sender != address(this) || borrowed != plan.amount) revert BadRoute();
        uint16 bps = v2FeeBps[msg.sender];
        if (bps == 0 || bps >= 10_000) revert BadV2Fee(bps);
        uint256 fee = (borrowed * bps) / (10_000 - bps) + 1;
        _settle(plan, borrowed, fee);
    }

    // --- Plan execution -------------------------------------------------------
    function _settle(Plan memory plan, uint256 borrowed, uint256 fee) private {
        uint256 current;
        if (plan.liq.active) {
            (uint256 seized, uint256 covered) = _liquidate(plan, borrowed);
            uint256 unspent = borrowed > covered ? borrowed - covered : 0;
            current = _runLegs(plan, seized) + unspent;
        } else {
            current = _runLegs(plan, borrowed);
        }
        if (current < plan.minOut) revert NotProfitable(current, plan.minOut);
        uint256 floor = _floor(plan);
        uint256 bpsFloor = (borrowed * profitFloorBps) / 10_000;
        if (bpsFloor > floor) floor = bpsFloor;
        if (current < fee + floor) revert NotProfitable(current, fee + floor);
        _repay(plan, borrowed, fee, current);
    }

    function _liquidate(Plan memory plan, uint256 borrowed) private returns (uint256 seized, uint256 covered) {
        if (plan.liq.collateral == address(0) || plan.liq.user == address(0)) revert BadRoute();
        if (plan.liq.debtToCover == 0 || plan.liq.debtToCover > borrowed) revert BadRoute();
        _call(aavePool, IAavePoolU.liquidationCall.selector);
        uint256 before = IERC20U(plan.liq.collateral).balanceOf(address(this));
        uint256 debtBefore = IERC20U(plan.asset).balanceOf(address(this));
        _approve(plan.asset, aavePool, plan.liq.debtToCover);
        IAavePoolU(aavePool).liquidationCall(
            plan.liq.collateral, plan.asset, plan.liq.user, plan.liq.debtToCover, plan.liq.receiveAToken
        );
        _approve(plan.asset, aavePool, 0);
        uint256 afterBal = IERC20U(plan.liq.collateral).balanceOf(address(this));
        if (afterBal <= before) revert BadRoute();
        uint256 debtAfter = IERC20U(plan.asset).balanceOf(address(this));
        if (debtBefore <= debtAfter) revert BadRoute();
        seized = afterBal - before;
        covered = debtBefore - debtAfter;
        if (covered > plan.liq.debtToCover) revert BadRoute();
    }

    function _runLegs(Plan memory plan, uint256 current) private returns (uint256) {
        address cursor = plan.liq.active ? plan.liq.collateral : plan.asset;
        return _runLegFrom(plan, 0, current, cursor);
    }

    function _runLegFrom(Plan memory plan, uint256 index, uint256 current, address cursor)
        private
        returns (uint256)
    {
        if (index == plan.legs.length) {
            if (cursor != plan.asset) revert BadRoute();
            return current;
        }
        Leg memory leg = plan.legs[index];
        if (leg.tokenIn != cursor) revert BadLegs(index);
        _call(router, IRouterU.multicall.selector);
        uint256 before = IERC20U(leg.tokenOut).balanceOf(address(this));
        _approve(leg.tokenIn, router, current);
        bytes[] memory calls = new bytes[](1);
        calls[0] = abi.encodeCall(
            IRouterU.exactInput,
            (IRouterU.ExactInputParams({
                path: abi.encodePacked(leg.tokenIn, leg.fee, leg.tokenOut),
                recipient: address(this),
                amountIn: current,
                amountOutMinimum: 0
            }))
        );
        bytes[] memory results = IRouterU(router).multicall(plan.deadline, calls);
        if (results.length != 1) revert BadRoute();
        _approve(leg.tokenIn, router, 0);
        uint256 afterBal = IERC20U(leg.tokenOut).balanceOf(address(this));
        if (afterBal <= before) revert BadLegs(index);
        return _runLegFrom(plan, index + 1, afterBal - before, leg.tokenOut);
    }

    function _floor(Plan memory plan) private view returns (uint256) {
        if (plan.minProfitUsd == 0) return 0;
        uint256 price = IOracleU(oracle).getAssetPrice(plan.asset);
        if (price == 0) revert BadPrice();
        uint256 decimals = _decimals(plan.asset);
        return (plan.minProfitUsd * (10 ** decimals)) / price;
    }

    function _repay(Plan memory plan, uint256 borrowed, uint256 fee, uint256 returned) private {
        uint256 available = IERC20U(plan.asset).balanceOf(address(this));
        uint256 owed = borrowed + fee;
        if (available < owed) revert NotProfitable(available, owed);
        address lender = lenders[plan.provider];
        if (lender == address(0)) revert ProviderNotRegistered(plan.provider);
        uint256 profit = available - owed;
        UniversalExecutor(address(this)).emitPlanExecuted(
            plan.provider, plan.asset, borrowed, fee, returned, profit, plan.liq.active
        );
        if (_pulls(plan.provider)) _approve(plan.asset, lender, owed);
        else _transfer(plan.asset, lender, owed);
        if (profit > 0) _transfer(plan.asset, owner, profit);
    }

    /// @notice Emits the public `PlanExecuted` log. Called only by this contract.
    function emitPlanExecuted(
        uint8 provider,
        address asset,
        uint256 borrowed,
        uint256 fee,
        uint256 returned,
        uint256 profit,
        bool liquidated
    ) external {
        if (msg.sender != address(this)) revert NotProvider(msg.sender);
        emit PlanExecuted(provider, asset, borrowed, fee, returned, profit, liquidated);
    }

    function _validate(Plan memory plan) private view {
        address cursor = plan.liq.active ? plan.liq.collateral : plan.asset;
        if (plan.liq.active) {
            if (plan.liq.collateral == address(0) || plan.liq.user == address(0)) revert BadRoute();
            if (plan.liq.collateral == plan.asset) revert BadRoute();
            if (plan.liq.debtToCover == 0 || plan.liq.debtToCover > plan.amount) revert BadRoute();
            if (!allowedCall[aavePool][IAavePoolU.liquidationCall.selector]) {
                revert CallNotAllowed(aavePool, IAavePoolU.liquidationCall.selector);
            }
        }
        address end = _validateLegs(plan, 0, cursor);
        if (end != plan.asset) revert BadRoute();
        if (plan.legs.length == 0 && !plan.liq.active) revert BadRoute();
        if (!allowedCall[router][IRouterU.multicall.selector]) {
            revert CallNotAllowed(router, IRouterU.multicall.selector);
        }
    }

    function _validateLegs(Plan memory plan, uint256 index, address cursor) private view returns (address) {
        if (index == plan.legs.length) return cursor;
        Leg memory leg = plan.legs[index];
        if (leg.tokenIn != cursor || leg.tokenIn == leg.tokenOut) revert BadLegs(index);
        if (leg.fee != 100 && leg.fee != 500 && leg.fee != 3000 && leg.fee != 10000) revert BadLegs(index);
        return _validateLegs(plan, index + 1, leg.tokenOut);
    }

    function _now() private view returns (uint256 ts) {
        assembly {
            ts := timestamp()
        }
    }

    function _consume(bytes memory data) private returns (Plan memory plan) {
        if (keccak256(data) != pending) revert NotPending();
        pending = bytes32(0);
        _activeProvider = address(0);
        emit ActiveProviderChanged(address(0));
        if (paused) revert Paused();
        plan = abi.decode(data, (Plan));
    }

    function _onlyActive() private view {
        if (msg.sender != _activeProvider || msg.sender == address(0)) revert NotProvider(msg.sender);
    }

    function _call(address target, bytes4 selector) private view {
        if (!allowedCall[target][selector]) revert CallNotAllowed(target, selector);
    }

    function _pulls(uint8 provider) private pure returns (bool) {
        return provider == PROVIDER_AAVE || provider == PROVIDER_SPARK || provider == PROVIDER_COMPOUND
            || provider == PROVIDER_EQUALIZER || provider == PROVIDER_DSS_FLASH || provider == PROVIDER_MORPHO;
    }

    function _side(address pool, address asset, uint256 amount) private view returns (uint256 a0, uint256 a1) {
        if (asset == IV3PoolU(pool).token0()) return (amount, 0);
        return (0, amount);
    }

    function _decimals(address token) private view returns (uint256) {
        (bool ok, bytes memory data) = token.staticcall(abi.encodeWithSignature("decimals()"));
        if (!ok || data.length < 32) revert BadDecimals();
        uint256 value = abi.decode(data, (uint256));
        if (value > 36) revert BadDecimals();
        return value;
    }

    function _approve(address token, address spender, uint256 amount) private {
        (bool ok, bytes memory data) = token.call(abi.encodeWithSignature("approve(address,uint256)", spender, amount));
        if (!ok || (data.length != 0 && !abi.decode(data, (bool)))) revert ApproveFailed();
    }

    function _transfer(address token, address to, uint256 amount) private {
        (bool ok, bytes memory data) = token.call(abi.encodeWithSignature("transfer(address,uint256)", to, amount));
        if (!ok || (data.length != 0 && !abi.decode(data, (bool)))) revert TransferFailed();
    }
}
