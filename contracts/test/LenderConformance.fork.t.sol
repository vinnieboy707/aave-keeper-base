// SPDX-License-Identifier: MIT
// PURPOSE: Solidity source Lender Conformance.fork.t for aave-keeper-base.
pragma solidity ^0.8.24;

import { FlashLiquidator, UniversalLiquidatorBase } from "../FlashLiquidator.sol";

/// One lender rule per test, against Base itself where the rule needs chain
/// state. Every test in this file is a proof: break the rule in the contract and
/// the test fails, it does not merely pass today.
///
///   FORK_RPC_URL=https://base-rpc.publicnode.com \
///     forge test --match-contract LenderConformanceForkTest -vv
///
/// Without `FORK_RPC_URL` every test here is skipped, so the offline suite stays
/// offline. The cheatcodes are declared locally, so this suite adds no
/// dependency that could change under it.
interface VmLender {
    function envOr(string calldata name, string calldata defaultValue) external returns (string memory);
    function createSelectFork(string calldata urlOrAlias) external returns (uint256);
    function skip(bool skipTest) external;
    function store(address target, bytes32 slot, bytes32 value) external;
    function recordLogs() external;
    function getRecordedLogs() external returns (Log[] memory);

    struct Log {
        bytes32[] topics;
        bytes data;
        address emitter;
    }
}

interface IERC20Lender {
    function balanceOf(address account) external view returns (uint256);
    function allowance(address owner, address spender) external view returns (uint256);
    function approve(address spender, uint256 amount) external returns (bool);
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function mint(address to, uint256 amount) external;
}

interface IV3FactoryLender {
    function getPool(address tokenA, address tokenB, uint24 fee) external view returns (address);
}

/// The owner must not be the operator, so the suite owns through a forwarder.
/// A second copy of the helper the other fork suites use, kept local so this file
/// owns exactly one file.
contract LenderOwner {
    function call(address target, bytes calldata data) external {
        (bool ok,) = target.call(data);
        require(ok, "owner call failed");
    }
}

/// A token the mock harness controls, so the FlashLiquidator test needs no
/// balance-slot guessing on a fork.
contract LenderToken {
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

/// Stands in for the Balancer Vault in the one test a real Aave position cannot
/// be fabricated for. It lends and calls back exactly as the Vault does.
contract LenderMockVault {
    function flashLoan(address recipient, address[] calldata tokens, uint256[] calldata amounts, bytes calldata userData)
        external
    {
        require(IERC20Lender(tokens[0]).transfer(recipient, amounts[0]), "mock vault lend failed");
        uint256[] memory fees = new uint256[](1);
        FlashLiquidator(payable(recipient)).receiveFlashLoan(tokens, amounts, fees, userData);
    }
}

/// Repays `debtToCover` and hands over collateral, like the Aave Pool.
contract LenderMockPool {
    address public immutable collateral;
    address public immutable debt;
    uint256 public seized;

    constructor(address collateral_, address debt_) {
        collateral = collateral_;
        debt = debt_;
    }

    uint256 public healthFactor = 9e17;

    function setSeized(uint256 amount) external {
        seized = amount;
    }

    function getUserAccountData(address)
        external
        view
        returns (uint256, uint256, uint256, uint256, uint256, uint256)
    {
        return (0, 0, 0, 0, 0, healthFactor);
    }

    function liquidationCall(address, address, address, uint256 debtToCover, bool) external {
        require(IERC20Lender(debt).transferFrom(msg.sender, address(this), debtToCover), "mock pool repay failed");
        require(IERC20Lender(collateral).transfer(msg.sender, seized), "mock pool seize failed");
    }
}

/// The swap target. It is only reached when the path check has passed, so the
/// error it throws is the proof that the allowlist let the call through.
contract LenderMockRouter {
    error RouterReached();

    function multicall(uint256, bytes[] calldata) external pure returns (bytes[] memory) {
        revert RouterReached();
    }
}

contract LenderConformanceForkTest {
    VmLender internal constant vm =
        VmLender(address(uint160(uint256(keccak256("hevm cheat code")))));

    // Base, read on 2026-12-10.
    address internal constant AAVE_POOL = 0xA238Dd80C259a72e81d7e4664a9801593F98d1c5;
    address internal constant BALANCER_VAULT = 0xBA12222222228d8Ba445958a75a0704d566BF2C8;
    address internal constant MORPHO = 0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb;
    address internal constant V3_FACTORY = 0x33128a8fC17869897dcE68Ed026d694621f6FDfD;
    address internal constant ROUTER = 0x2626664c2603336E57B271c5C0b26F421741e481;
    address internal constant V4_MANAGER = 0x498581fF718922c3f8e6A244956aF099B2652b2b;
    address internal constant ORACLE = 0x2Cc0Fc26eD4563A5ce5e8bdcfe1A2878676Ae156;

    address internal constant WETH = 0x4200000000000000000000000000000000000006;
    address internal constant USDC = 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913;

    /// The fee buffer the route needs: a round trip pays two swap fees, so the
    /// contract must start with a little of the borrowed asset.
    uint256 internal constant BUFFER = 0.01 ether;

    LenderOwner internal ownerContract;
    FlashLiquidator internal executor;

    function setUp() public {
        string memory url = vm.envOr("FORK_RPC_URL", string(""));
        vm.skip(bytes(url).length == 0);
        vm.createSelectFork(url);

        ownerContract = new LenderOwner();
        executor = new FlashLiquidator(
            address(ownerContract), address(this), BALANCER_VAULT, AAVE_POOL, ROUTER, ORACLE, 0
        );
        configureUniversalFrom(address(ownerContract), address(executor), MORPHO, V4_MANAGER, V3_FACTORY, WETH);
        _ownerCall(abi.encodeWithSignature("setMaxLoan(address,uint256)", WETH, 100 ether));
        _ownerCall(abi.encodeWithSignature("setMaxGasPrice(uint256)", type(uint256).max));
        _fundWETH(address(executor), BUFFER);
    }

    // --- 1. Balancer V2 ------------------------------------------------------

    /// The Vault lends, the callback repays `amounts + feeAmounts` by transfer,
    /// and the Vault's own balance is never below what it was before the loan.
    function testForkBalancerLoanIsRepaidWithFeeAmounts() public {
        uint256 vaultBefore = IERC20Lender(WETH).balanceOf(BALANCER_VAULT);
        uint256 ownerBefore = IERC20Lender(WETH).balanceOf(address(ownerContract));

        _run(2, address(0));

        require(IERC20Lender(WETH).balanceOf(BALANCER_VAULT) >= vaultBefore, "the Vault was left short");
        // Profit is paid to the immutable owner, which the suite owns through a
        // forwarder so the owner and the operator stay separate keys.
        require(IERC20Lender(WETH).balanceOf(address(ownerContract)) > ownerBefore, "no profit reached the owner");
    }

    // --- 2. Aave V3 ----------------------------------------------------------

    /// Aave pulls `amount + premium` with `transferFrom` after the callback, so
    /// the route must leave the balance and the allowance in place, and the
    /// allowance must be gone when the loan call returns.
    function testForkAavePremiumIsPulledAndNotApprovedAfterwards() public {
        uint256 premiumBps = _aavePremiumBps();
        require(premiumBps > 0, "Aave quotes no premium on Base");

        vm.recordLogs();
        _run(1, address(0));

        (uint256 borrowed, uint256 fee,,) = _lastRoute();
        require(borrowed == 1 ether, "wrong borrowed amount");
        require(fee == (borrowed * premiumBps) / 10_000, "the premium was not the live 5 bps");
        require(IERC20Lender(WETH).allowance(address(executor), AAVE_POOL) == 0, "an Aave allowance outlived the loan");
    }

    // --- 3. Morpho Blue ------------------------------------------------------

    /// Morpho pulls the assets back with `transferFrom` after the callback. The
    /// old contract sent them with `transfer` and gave no allowance, so this test
    /// failed with an insufficient-allowance revert. It must now succeed, and the
    /// allowance must be revoked in the same transaction.
    function testForkMorphoPullsTheRepayment() public {
        _run(3, address(0));
        require(IERC20Lender(WETH).allowance(address(executor), MORPHO) == 0, "a Morpho allowance outlived the loan");
        require(IERC20Lender(WETH).balanceOf(MORPHO) > 0, "Morpho holds no WETH after the loan");
    }

    // --- 4 and 5. Uniswap V3: a lender, and a swap venue --------------------

    /// A V3 pool may only be a lender when the owner has allowed it. The factory
    /// check is not enough on its own: an allowlist that is empty refuses all.
    function testForkUniswapV3FlashPoolMustBeAllowed() public {
        address pool = _pool(WETH, USDC, 500);
        require(pool != address(0), "no WETH/USDC 0.05% pool on Base");

        UniversalLiquidatorBase.Leg[] memory legs = _legs();
        UniversalLiquidatorBase.Route memory route = _route(4, pool, WETH, 1 ether, legs);

        try executor.execute(route) {
            revert("an unallowed pool lent");
        } catch (bytes memory reason) {
            require(bytes4(reason) == UniversalLiquidatorBase.PoolNotAllowed.selector, "wrong refusal: not the allowlist");
        }
    }

    /// The same rule for a swap leg: the pool a leg trades in must be allowed.
    function testForkUniswapV3LegPoolMustBeAllowed() public {
        UniversalLiquidatorBase.Leg[] memory legs = _legs();
        UniversalLiquidatorBase.Route memory route = _route(1, address(0), WETH, 1 ether, legs);

        try executor.execute(route) {
            revert("an unallowed leg pool was used");
        } catch (bytes memory reason) {
            require(bytes4(reason) == UniversalLiquidatorBase.PoolNotAllowed.selector, "wrong refusal: not the allowlist");
        }
    }

    // --- 6. The FlashLiquidator's swap allowlist -----------------------------

    /// A real Aave liquidation cannot be fabricated on a fork, so the lender and
    /// the pool are doubles here. Everything the rule depends on is real: the
    /// contract's own code path, its one-shot binding, its approval and its
    /// allowlist. The unallowed path must be refused by name, and the same call
    /// with the path allowed must reach the router.
    function testForkFlashLiquidatorRefusesAnUnallowedPath() public {
        LenderToken debt = new LenderToken();
        LenderToken collateral = new LenderToken();
        LenderMockVault vault = new LenderMockVault();
        LenderMockPool pool = new LenderMockPool(address(collateral), address(debt));
        LenderMockRouter router = new LenderMockRouter();

        FlashLiquidator liquidator =
            new FlashLiquidator(address(this), address(0xB0B), address(vault), address(pool), address(router), ORACLE, 0);
        liquidator.setMaxLoan(address(debt), type(uint256).max);
        liquidator.setMaxGasPrice(type(uint256).max);

        debt.mint(address(vault), 1_000e18);
        collateral.mint(address(pool), 10e18);
        pool.setSeized(1e18);

        // The packed path the keeper builds: collateral + fee + debt, 43 bytes.
        bytes memory path = abi.encodePacked(address(collateral), uint24(500), address(debt));
        UniversalLiquidatorBase.Params memory p = UniversalLiquidatorBase.Params({
            collateralAsset: address(collateral),
            debtAsset: address(debt),
            user: address(0xBEEF),
            debtToCover: 100e18,
            swapPath: path,
            deadline: block.timestamp + 300
        });

        try liquidator.liquidate(p) {
            revert("an unallowed path was swapped");
        } catch (bytes memory reason) {
            require(bytes4(reason) == UniversalLiquidatorBase.PathNotAllowed.selector, "wrong refusal: not the path allowlist");
        }

        liquidator.setPathAllowed(path, true);
        require(liquidator.allowedPath(keccak256(path)), "the owner's allow did not take");

        try liquidator.liquidate(p) {
            revert("the router should have reverted");
        } catch (bytes memory reason) {
            require(bytes4(reason) == LenderMockRouter.RouterReached.selector, "the allowed path did not reach the router");
        }
    }

    // --- 7. Euler V2 ---------------------------------------------------------

    /// Euler is a lender of the universal contract. Its callback is
    /// `onFlashLoan(bytes)`: the one deployment the keeper sends to serves both
    /// `execute` and `liquidateRoute`, and it refuses a stranger with `NotProvider`.
    function testForkEulerIsALenderOfTheUniversalContract() public {
        bytes memory data = abi.encode(_route(6, address(0xE0E0), WETH, 1 ether, _legs()));

        (bool accepted, bytes memory reason) = address(executor).call(abi.encodeWithSignature("onFlashLoan(bytes)", data));
        require(!accepted, "the Euler callback accepted a stranger");
        require(bytes4(reason) == UniversalLiquidatorBase.NotProvider.selector, "the Euler callback refused for the wrong reason");

        // A second deployment of the same universal contract, so the presence of
        // the callback is read from the dispatcher rather than assumed.
        FlashLiquidator liquidator = new FlashLiquidator(
            address(this), address(0xB0B), address(0xBA1), address(0xBEEF), address(0xF0F0), ORACLE, 0
        );
        (bool present, bytes memory refused) = address(liquidator).call(abi.encodeWithSignature("onFlashLoan(bytes)", bytes("")));
        require(!present, "the universal liquidator accepted a stranger's Euler callback");
        require(bytes4(refused) == UniversalLiquidatorBase.NotProvider.selector, "the universal liquidator has no Euler callback");
    }

    // --- helpers -------------------------------------------------------------

    function _run(uint8 provider, address providerAddress) internal {
        UniversalLiquidatorBase.Leg[] memory legs = _legs();
        _allow(legs);
        executor.execute(_route(provider, providerAddress, WETH, 1 ether, legs));
    }

    function _allow(UniversalLiquidatorBase.Leg[] memory legs) internal {
        for (uint256 i = 0; i < legs.length; i++) {
            _ownerCall(abi.encodeWithSignature("setAllowedPool(address,bool)", legs[i].pool, true));
        }
    }

    function _legs() internal view returns (UniversalLiquidatorBase.Leg[] memory legs) {
        legs = new UniversalLiquidatorBase.Leg[](2);
        legs[0] = UniversalLiquidatorBase.Leg({
            kind: 1,
            tokenIn: WETH,
            tokenOut: USDC,
            pool: _pool(WETH, USDC, 500),
            fee: 500,
            tickSpacing: 0,
            hooks: address(0),
            zeroForOne: true,
            sqrtPriceLimitX96: 0,
            minOut: 0
        });
        legs[1] = UniversalLiquidatorBase.Leg({
            kind: 1,
            tokenIn: USDC,
            tokenOut: WETH,
            pool: _pool(USDC, WETH, 100),
            fee: 100,
            tickSpacing: 0,
            hooks: address(0),
            zeroForOne: true,
            sqrtPriceLimitX96: 0,
            minOut: 0
        });
    }

    function _route(uint8 provider, address providerAddress, address asset, uint256 amount, UniversalLiquidatorBase.Leg[] memory legs)
        internal
        view
        returns (UniversalLiquidatorBase.Route memory)
    {
        return UniversalLiquidatorBase.Route({
            provider: provider,
            providerAddress: providerAddress,
            asset: asset,
            amount: amount,
            minOut: 0,
            minProfitUsd: 0,
            deadline: block.timestamp + 300,
            legs: legs
        });
    }

    function _ownerCall(bytes memory data) internal {
        ownerContract.call(address(executor), data);
    }

    function _pool(address a, address b, uint24 fee) internal view returns (address) {
        (bool ok, bytes memory data) =
            V3_FACTORY.staticcall(abi.encodeWithSignature("getPool(address,address,uint24)", a, b, fee));
        if (!ok || data.length < 32) return address(0);
        return abi.decode(data, (address));
    }

    function _aavePremiumBps() internal view returns (uint256) {
        (bool ok, bytes memory data) = AAVE_POOL.staticcall(abi.encodeWithSignature("FLASHLOAN_PREMIUM_TOTAL()"));
        if (!ok || data.length < 32) return 0;
        return abi.decode(data, (uint256));
    }

    function _lenderPoolOf(address target) internal view returns (address) {
        (bool ok, bytes memory data) = target.staticcall(abi.encodeWithSignature("aavePool()"));
        require(ok && data.length >= 32, "no aavePool getter");
        return abi.decode(data, (address));
    }

    /// WETH9 keeps balances at slot 3, but the slot is searched rather than
    /// assumed: a silent wrong slot would make these tests meaningless.
    function _fundWETH(address who, uint256 amount) internal {
        for (uint256 slot = 0; slot < 10; slot++) {
            vm.store(WETH, keccak256(abi.encode(who, slot)), bytes32(amount));
            if (IERC20Lender(WETH).balanceOf(who) == amount) return;
        }
        revert("could not locate the WETH balance slot");
    }

    function _lastRoute() internal returns (uint256 borrowed, uint256 fee, uint256 returned, uint256 profit) {
        VmLender.Log[] memory logs = vm.getRecordedLogs();
        bytes32 topic = keccak256("RouteExecuted(uint8,address,uint256,uint256,uint256,uint256)");
        for (uint256 i = logs.length; i > 0; i--) {
            VmLender.Log memory entry = logs[i - 1];
            if (entry.emitter == address(executor) && entry.topics.length > 0 && entry.topics[0] == topic) {
                (borrowed, fee, returned, profit) = abi.decode(entry.data, (uint256, uint256, uint256, uint256));
                return (borrowed, fee, returned, profit);
            }
        }
        revert("no RouteExecuted event");
    }
}

/// Records the universal contract's per-chain settings through the test's owner
/// helper: all 18 providers enabled, default fee tier 500.
function configureUniversalFrom(
    address ownerContract, address target, address morpho_, address pm_, address factory_, address weth_
) {
    uint8[] memory ids = new uint8[](18);
    for (uint8 i = 0; i < 18; i++) ids[i] = i + 1;
    UniversalLiquidatorBase.ChainSettings memory settings = UniversalLiquidatorBase.ChainSettings({
        morpho: morpho_,
        poolManager: pm_,
        v3Factory: factory_,
        weth: weth_,
        swapFee: 500,
        providers: ids
    });
    bytes memory data = abi.encodeWithSignature(
        "configureUniversal((address,address,address,address,uint24,uint8[]))", settings
    );
    (bool ok,) = ownerContract.call(abi.encodeWithSignature("call(address,bytes)", target, data));
    require(ok, "configureUniversal failed");
}
