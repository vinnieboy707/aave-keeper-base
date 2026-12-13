import { parseAbi, parseAbiItem } from 'viem';

// ABI surface is a custody boundary: every function here can be encoded into a
// signed transaction. Adding one is a Tier 0 change (docs/CRITICALITY.md).

/** Aave V3 Pool — the contract that owns every position. */
export const poolAbi = parseAbi([
  'function getUserAccountData(address user) view returns (uint256 totalCollateralBase, uint256 totalDebtBase, uint256 availableBorrowsBase, uint256 currentLiquidationThreshold, uint256 ltv, uint256 healthFactor)',
  'function liquidationCall(address collateralAsset, address debtAsset, address user, uint256 debtToCover, bool receiveAToken)',
  'function getReservesList() view returns (address[])',
  // Read-only identity check: a real Pool reports the reserve it holds.
  'function getReserveData(address asset) view returns (uint256 configuration, uint128 liquidityIndex, uint128 currentLiquidityRate, uint128 variableBorrowIndex, uint128 currentVariableBorrowRate, uint128 currentStableBorrowRate, uint40 lastUpdateTimestamp, uint16 idleBorrowingRate, address aTokenAddress, address stableDebtTokenAddress, address variableDebtTokenAddress, address interestRateStrategyAddress, uint128 accruedToTreasury, uint128 unbacked, uint128 isolationModeTotalDebt)',
]);

/** Balancer V2 Vault — read-only identity check for the flash-loan source. */
export const balancerVaultAbi = parseAbi(['function getProtocolFeesCollector() view returns (address)']);

/** Uniswap V3 SwapRouter02 — `WETH9()` identifies which chain the router is on. */
export const swapRouter02Abi = parseAbi(['function WETH9() view returns (address)']);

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
  'function name() view returns (string)',
]);

/** Deployed FlashLiquidator (contracts/FlashLiquidator.sol). */
export const flashLiquidatorAbi = parseAbi([
  'struct Params { address collateralAsset; address debtAsset; address user; uint256 debtToCover; uint256 minProfit; bytes swapPath; }',
  'function liquidate(Params p)',
  'function setOperator(address operator)',
  'function setPaused(bool paused)',
  'function rescueToken(address token, address to, uint256 amount)',
  'function owner() view returns (address)',
  'function operator() view returns (address)',
  'function paused() view returns (bool)',
  'function vault() view returns (address)',
  'function pool() view returns (address)',
  'function router() view returns (address)',
  'event Liquidated(address indexed user, address indexed debtAsset, address indexed collateralAsset, uint256 debtCovered, uint256 collateralSeized, uint256 flashFee, uint256 profit)',
  'event OperatorChanged(address indexed operator)',
  'event PausedChanged(bool paused)',
  'event Rescued(address indexed token, address indexed to, uint256 amount)',
]);

/** Uniswap V3 factory and pool — used only to prove a swap route exists. */
export const uniswapFactoryAbi = parseAbi([
  'function getPool(address tokenA, address tokenB, uint24 fee) view returns (address pool)',
]);

export const uniswapPoolAbi = parseAbi(['function liquidity() view returns (uint128)']);

/** Emitted by the Pool on every borrow; `onBehalfOf` is the debt owner. */
export const borrowEvent = parseAbiItem(
  'event Borrow(address indexed reserve, address user, address indexed onBehalfOf, uint256 amount, uint8 interestRateMode, uint256 borrowRate, uint16 indexed referralCode)',
);
