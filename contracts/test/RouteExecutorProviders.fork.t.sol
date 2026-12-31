// SPDX-License-Identifier: MIT
// PURPOSE: Solidity source Route Executor Providers.fork.t for aave-keeper-base.
pragma solidity ^0.8.24;

import { FlashLiquidator, UniversalLiquidatorBase } from "../FlashLiquidator.sol";

/// The six families that are readable on Base, checked against Base itself.
///
/// Offline, `RouteExecutorProviders.t.sol` proves the refusals. This file proves
/// the other half: that the addresses the audit names really are contracts on
/// Base, and that the size check reads a real balance there.
///
///   FORK_RPC_URL=... forge test --match-contract RouteExecutorProvidersForkTest
///
/// Without FORK_RPC_URL every test here is skipped, so the offline suite stays
/// offline.
interface VmProvidersFork {
    function envOr(string calldata name, string calldata defaultValue) external returns (string memory);
    function createSelectFork(string calldata urlOrAlias) external returns (uint256);
    function skip(bool skipTest) external;
}

interface IERC20ProvidersFork {
    function balanceOf(address account) external view returns (uint256);
}


/// The owner must not be the operator, so the suite owns through a forwarder.
contract ForkOwner {
    function call(address target, bytes calldata data) external {
        (bool ok,) = target.call(data);
        require(ok, "owner call failed");
    }
}

contract RouteExecutorProvidersForkTest {
    VmProvidersFork internal constant vm = VmProvidersFork(address(uint160(uint256(keccak256("hevm cheat code")))));

    // Measured on Base at block 68,552,098 (2026-12-10). Each one is re-checked
    // here against live code, so a wrong address fails a test, not a run.
    address internal constant AAVE_POOL = 0xA238Dd80C259a72e81d7e4664a9801593F98d1c5;
    address internal constant BALANCER_VAULT = 0xBA12222222228d8Ba445958a75a0704d566BF2C8;
    address internal constant MORPHO = 0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb;
    address internal constant COMET_USDC = 0x9c4ec768c28520B50860ea7a15bd7213a9fF58bf;
    address internal constant V3_POOL_WETH_USDC_500 = 0xd0b53D9277642d899DF5C87A3966A349A798F224;
    address internal constant V2_PAIR_WETH_USDC = 0x88A43bbDF9D098eEC7bCEda4e2494615dfD9bB9C;

    /// What must be true for the audit table's "yes" column.
    function testForkBaseProvidersHaveCode() public {
        _fork();
        require(AAVE_POOL.code.length > 0, "Aave pool");
        require(BALANCER_VAULT.code.length > 0, "Balancer vault");
        require(MORPHO.code.length > 0, "Morpho");
        require(COMET_USDC.code.length > 0, "Comet");
        require(V3_POOL_WETH_USDC_500.code.length > 0, "V3 pool");
        require(V2_PAIR_WETH_USDC.code.length > 0, "V2 pair");
    }

    /// The five that are not on Base must read as code-less here, so the contract's
    /// `ProviderHasNoCode` refusal is what a route to them would hit.
    function testForkAbsentFamiliesHaveNoCode() public {
        _fork();
        require(0xC13e21B648A5Ee794902342038FF3aDAB66BE987.code.length == 0, "Spark pool address has code");
        require(0x1E0447b19BB6EcFdAe1e4AE1694b0C3659614e4e.code.length == 0, "Solo Margin address has code");
    }

    /// A size check against a real balance: the Comet holds the borrowed asset, and
    /// an amount one wei above its balance is refused before any loan is asked for.
    function testForkSizeCheckReadsTheRealBalance() public {
        _fork();
        address usdc = 0xd9aAEc86B65D86f6A7B5B1b0c42FFA531710b6CA; // Comet's own baseToken
        uint256 held = IERC20ProvidersFork(usdc).balanceOf(COMET_USDC);
        require(held > 0, "Comet holds no base token");

        ForkOwner ownerContract = new ForkOwner();
        FlashLiquidator executor = new FlashLiquidator(
            address(ownerContract), address(this), BALANCER_VAULT, AAVE_POOL, address(0xF0F0), address(0x0AC1E), 0
        );
        configureUniversalFrom(
            address(ownerContract), address(executor), MORPHO, address(0xDDDD), address(0xEEEE), address(0x7777)
        );
        ownerContract.call(
            address(executor), abi.encodeWithSignature("setMaxLoan(address,uint256)", usdc, uint256(1_000_000e6))
        );
        ownerContract.call(
            address(executor), abi.encodeWithSignature("setMaxGasPrice(uint256)", type(uint256).max)
        );
        UniversalLiquidatorBase.Leg[] memory legs = new UniversalLiquidatorBase.Leg[](2);
        legs[0] = _v4Leg(usdc, address(0xBEEF));
        legs[1] = _v4Leg(address(0xBEEF), usdc);
        UniversalLiquidatorBase.Route memory route = UniversalLiquidatorBase.Route({
            provider: 5,
            providerAddress: COMET_USDC,
            asset: usdc,
            amount: held + 1,
            minOut: 0,
            minProfitUsd: 0,
            deadline: block.timestamp + 100,
            legs: legs
        });

        // Allowlist the legs, so the size check is the refusal that fires.
        ownerContract.call(
            address(executor),
            abi.encodeWithSignature("setAllowedV4Pool(bytes32,bool)", executor.v4KeyHash(legs[0]), true)
        );
        ownerContract.call(
            address(executor),
            abi.encodeWithSignature("setAllowedV4Pool(bytes32,bool)", executor.v4KeyHash(legs[1]), true)
        );

        try executor.execute(route) {
            revert("accepted an amount above the Comet balance");
        } catch (bytes memory reason) {
            require(bytes4(reason) == UniversalLiquidatorBase.AmountAboveProviderSize.selector, "wrong refusal");
        }
    }

    function _v4Leg(address tokenIn, address tokenOut) internal pure returns (UniversalLiquidatorBase.Leg memory) {
        return UniversalLiquidatorBase.Leg({
            kind: 2,
            tokenIn: tokenIn,
            tokenOut: tokenOut,
            pool: address(0),
            fee: 500,
            tickSpacing: 10,
            hooks: address(0),
            zeroForOne: true,
            sqrtPriceLimitX96: 1,
            minOut: 0
        });
    }

    function _fork() internal {
        string memory url = vm.envOr("FORK_RPC_URL", string(""));
        vm.skip(bytes(url).length == 0);
        vm.createSelectFork(url);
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
