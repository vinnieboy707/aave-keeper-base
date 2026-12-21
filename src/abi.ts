import { parseAbi, parseAbiItem } from 'viem';

// ABI surface is a custody boundary: every function here can be encoded into a
// signed transaction. Adding one is a Tier 0 change (docs/CRITICALITY.md).

/** Aave V3 Pool — the contract that owns every position. */
export const poolAbi = parseAbi([
  'function getUserAccountData(address user) view returns (uint256 totalCollateralBase, uint256 totalDebtBase, uint256 availableBorrowsBase, uint256 currentLiquidationThreshold, uint256 ltv, uint256 healthFactor)',
  'function liquidationCall(address collateralAsset, address debtAsset, address user, uint256 debtToCover, bool receiveAToken)',
  'function getReservesList() view returns (address[])',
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

/** Deployed FlashLiquidator (contracts/FlashLiquidator.sol). */
export const flashLiquidatorAbi = parseAbi([
  'struct Params { address collateralAsset; address debtAsset; address user; uint256 debtToCover; bytes swapPath; uint256 deadline; }',
  'function liquidate(Params p)',
  'function emitLiquidated(address user, address debtAsset, address collateralAsset, uint256 debtCovered, uint256 collateralSeized, uint256 flashFee, uint256 profit)',
  'function receiveFlashLoan(address[] tokens, uint256[] amounts, uint256[] feeAmounts, bytes userData)',
  'function setOperator(address operator)',
  'function setPaused(bool paused)',
  'function setMinProfitBps(uint256 minProfitBps)',
  'function setPathAllowed(bytes path, bool allowed)',
  'function setSwapTarget(address target, bool allowed)',
  'function rescueToken(address token, address to, uint256 amount)',
  'function rescueETH(address to, uint256 amount)',
  'function setMaxLoan(address asset, uint256 amount)',
  'function setMaxGasPrice(uint256 gasPrice)',
  'function owner() view returns (address)',
  'function operator() view returns (address)',
  'function paused() view returns (bool)',
  'function allowedPath(bytes32 pathHash) view returns (bool)',
  'function swapTargetAllowed(address target) view returns (bool)',
  'function vault() view returns (address)',
  'function pool() view returns (address)',
  'function router() view returns (address)',
  'function oracle() view returns (address)',
  'function minProfitBps() view returns (uint256)',
  'function pending() view returns (bytes32)',
  'function maxLoan(address asset) view returns (uint256)',
  'function maxGasPrice() view returns (uint256)',
  'event Liquidated(address indexed user, address indexed debtAsset, address indexed collateralAsset, uint256 debtCovered, uint256 collateralSeized, uint256 flashFee, uint256 profit)',
  'event OperatorChanged(address indexed operator)',
  'event PausedChanged(bool paused)',
  'event MinProfitBpsChanged(uint256 minProfitBps)',
  'event Rescued(address indexed token, address indexed to, uint256 amount)',
  'event MaxLoanChanged(address indexed asset, uint256 amount)',
  'event MaxGasPriceChanged(uint256 gasPrice)',
  'event PathAllowedChanged(bytes32 indexed pathHash, bool allowed)',
  'event SwapTargetAllowedChanged(address indexed target, bool allowed)',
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
