/**
 * abi — keeper module. Its exported behavior is guarded by tests and by callers in src/.
 */
import { parseAbi, parseAbiItem } from 'viem';

// ABI surface is a custody boundary: every function here can be encoded into a
// signed transaction. Adding one is a Tier 0 change (docs/CRITICALITY.md).

/** Aave V3 Pool — the contract that owns every position. */
export const poolAbi = parseAbi([
  'function getUserAccountData(address user) view returns (uint256 totalCollateralBase, uint256 totalDebtBase, uint256 availableBorrowsBase, uint256 currentLiquidationThreshold, uint256 ltv, uint256 healthFactor)',
  'function liquidationCall(address collateralAsset, address debtAsset, address user, uint256 debtToCover, bool receiveAToken)',
  'function getReservesList() view returns (address[])',
  'function getConfiguration(address asset) view returns (uint256)',
]);

/** AaveProtocolDataProvider — per-user, per-reserve balances and risk config. */
export const dataProviderAbi = parseAbi([
  'function getUserReserveData(address asset, address user) view returns (uint256 currentATokenBalance, uint256 currentStableDebt, uint256 currentVariableDebt, uint256 principalStableDebt, uint256 scaledVariableDebt, uint256 stableBorrowRate, uint256 liquidityRate, uint40 stableRateLastUpdated, bool usageAsCollateralEnabled)',
  'function getReserveConfigurationData(address asset) view returns (uint256 decimals, uint256 ltv, uint256 liquidationThreshold, uint256 liquidationBonus, uint256 reserveFactor, bool usageAsCollateralEnabled, bool borrowingEnabled, bool stableBorrowRateEnabled, bool isActive, bool isFrozen)',
]);

/** AaveOracle — prices in the pool's base currency (USD, 8 decimals on Base). */
export const oracleAbi = parseAbi(['function getAssetPrice(address asset) view returns (uint256)']);

export const erc20Abi = parseAbi([
  'function decimals() view returns (uint8)',
  'function balanceOf(address owner) view returns (uint256)',
  'function allowance(address owner, address spender) view returns (uint256)',
  'function approve(address spender, uint256 amount) returns (bool)',
  'function symbol() view returns (string)',
]);

/** Universal FlashLiquidator (contracts/FlashLiquidator.sol): every function and event the compiled artifact defines. */
export const flashLiquidatorAbi = parseAbi([
  'function DPPFlashLoanCall(address, uint256, uint256, bytes)',
  'function DSPFlashLoanCall(address, uint256, uint256, bytes)',
  'function DVMFlashLoanCall(address, uint256, uint256, bytes)',
  'function LEG_V3() view returns (uint8)',
  'function MAX_BATCH() view returns (uint256)',
  'function LEG_V4() view returns (uint8)',
  'function allowedPath(bytes32) view returns (bool)',
  'function allowedPool(address) view returns (bool)',
  'function allowedV4Pool(bytes32) view returns (bool)',
  'function callFunction(address, (address,uint256), bytes)',
  'function clearTreasury()',
  'function coinbaseBribeBps() view returns (uint16)',
  'function configureUniversal((address,address,address,address,uint24,uint8[]) settings)',
  'function emitActiveProviderChanged(address provider)',
  'function emitCoinbaseBribePaid(address coinbase, uint256 amount)',
  'function emitLiquidationAttempt(address user, uint256 attempt, uint256 amount)',
  'function emitLiquidated(address user, address debtAsset, address collateralAsset, uint256 debtCovered, uint256 collateralSeized, uint256 flashFee, uint256 profit)',
  'function emitPendingChanged(bytes32 pendingHash)',
  'function emitRouteExecuted(uint8 provider, address asset, uint256 borrowed, uint256 fee, uint256 returned, uint256 profit)',
  'function execute((uint8,address,address,uint256,uint256,uint256,uint256,(uint8,address,address,address,uint24,int24,address,bool,uint160)[]) route)',
  'function executeOperation(address, uint256, uint256, address, bytes) returns (bool)',
  'function executeOperation(address[], uint256[], uint256[], address, bytes) returns (bool)',
  'function liquidate((address,address,address,uint256,bytes,uint256) p)',
  'function liquidateBatch((uint8,address,address,address,address,uint256,uint256,uint256,(uint8,address,address,address,uint24,int24,address,bool,uint160)[])[] routes)',
  'function liquidateRoute((uint8,address,address,address,address,uint256,uint256,uint256,(uint8,address,address,address,uint24,int24,address,bool,uint160)[]) r)',
  'function maxGasPrice() view returns (uint256)',
  'function maxLoan(address) view returns (uint256)',
  'function minProfitBps() view returns (uint256)',
  'function morpho() view returns (address)',
  'function onBalancerV3FlashLoan(bytes)',
  'function onFlashLoan(address, address, uint256, uint256, bytes) returns (bytes32)',
  'function onFlashLoan(bytes)',
  'function onMorphoFlashLoan(uint256, bytes)',
  'function operator() view returns (address)',
  'function oracle() view returns (address)',
  'function owner() view returns (address)',
  'function pancakeCall(address, uint256, uint256, bytes)',
  'function pancakeV3FlashCallback(uint256, uint256, bytes)',
  'function paused() view returns (bool)',
  'function pending() view returns (bytes32)',
  'function pool() view returns (address)',
  'function poolManager() view returns (address)',
  'function providerEnabled(uint8) view returns (bool)',
  'function receiveFlashLoan(address[], uint256[], uint256[], bytes)',
  'function rescueETH(address to, uint256 amount)',
  'function rescueToken(address token, address to, uint256 amount)',
  'function router() view returns (address)',
  'function setAllowedPool(address pool_, bool allowed)',
  'function setAllowedV4Pool(bytes32 keyHash, bool allowed)',
  'function setCoinbaseBribeBps(uint16 bps)',
  'function setMaxGasPrice(uint256 maxGasPrice_)',
  'function setMaxLoan(address asset, uint256 cap)',
  'function setMinProfitBps(uint256 minProfitBps_)',
  'function setOperator(address operator_)',
  'function setPathAllowed(bytes path, bool allowed)',
  'function setPaused(bool paused_)',
  'function setProviderEnabled(uint8 provider, bool enabled)',
  'function setSwapTarget(address target, bool allowed)',
  'function setTreasury(address treasury_)',
  'function setV2Fee(address pair, uint16 bps)',
  'function swapFee() view returns (uint24)',
  'function swapTargetAllowed(address) view returns (bool)',
  'function treasury() view returns (address)',
  'function uniswapV2Call(address, uint256, uint256, bytes)',
  'function uniswapV3FlashCallback(uint256, uint256, bytes)',
  'function unlockCallback(bytes) returns (bytes)',
  'function v2FeeBps(address) view returns (uint16)',
  'function v3Factory() view returns (address)',
  'function v4KeyHash((uint8,address,address,address,uint24,int24,address,bool,uint160) leg) view returns (bytes32)',
  'function vault() view returns (address)',
  'function weth() view returns (address)',
  'event ActiveProviderChanged(address indexed provider)',
  'event CoinbaseBribeBpsChanged(uint16 bps)',
  'event CoinbaseBribePaid(address indexed coinbase, uint256 amount)',
  'event Configured(address morpho, address poolManager, address v3Factory, address weth, uint24 swapFee)',
  'event FlashPendingChanged(bytes32 pendingFlashHash)',
  'event Liquidated(address indexed user, address indexed debtAsset, address indexed collateralAsset, uint256 debtCovered, uint256 collateralSeized, uint256 flashFee, uint256 profit)',
  'event MaxGasPriceChanged(uint256 maxGasPrice)',
  'event MaxLoanChanged(address indexed asset, uint256 cap)',
  'event LiquidationAttempt(address indexed user, uint256 attempt, uint256 amount)',
  'event MinProfitBpsChanged(uint256 minProfitBps)',
  'event OperatorChanged(address indexed operator)',
  'event PathAllowedChanged(bytes32 indexed pathHash, bool allowed)',
  'event PausedChanged(bool paused)',
  'event PendingChanged(bytes32 pendingHash)',
  'event ProviderEnabledChanged(uint8 indexed provider, bool enabled)',
  'event Rescued(address indexed token, address indexed to, uint256 amount)',
  'event RouteExecuted(uint8 indexed provider, address indexed asset, uint256 borrowed, uint256 flashFee, uint256 returned, uint256 profit)',
  'event SwapTargetAllowedChanged(address indexed target, bool allowed)',
  'event TreasuryChanged(address indexed treasury)',
]);

/** FlashLiquidator v2's swap-path allowlist: one bool per `keccak256(path)`. */
export const pathAllowlistAbi = parseAbi(['function allowedPath(bytes32 pathHash) view returns (bool)']);

/** Uniswap V3 factory and pool — used only to prove a swap route exists. */
export const uniswapFactoryAbi = parseAbi([
  'function getPool(address tokenA, address tokenB, uint24 fee) view returns (address pool)',
]);

export const uniswapPoolAbi = parseAbi(['function liquidity() view returns (uint128)']);

/** Emitted by the Pool on every borrow; `onBehalfOf` is the debt owner. */
export const borrowEvent = parseAbiItem(
  'event Borrow(address indexed reserve, address user, address indexed onBehalfOf, uint256 amount, uint8 interestRateMode, uint256 borrowRate, uint16 indexed referralCode)',
);
