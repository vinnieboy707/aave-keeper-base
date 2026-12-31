// SPDX-License-Identifier: MIT
// PURPOSE: Solidity source Universal Executor.fork.t for aave-keeper-base.
pragma solidity ^0.8.24;

import {UniversalExecutor, IAavePoolU} from "../UniversalExecutor.sol";

interface VmUEFork {
    function envOr(string calldata name, string calldata defaultValue) external returns (string memory);
    function skip(bool skipTest) external;
    function createSelectFork(string calldata urlOrAlias) external returns (uint256);
}

/// Fork proof for the same UniversalExecutor source on all three chains. Reads
/// only: it deploys the contract on the fork and checks registry choice against
/// the live Aave V3 reserve. It never sends a transaction on a real chain.
contract UniversalExecutorForkTest {
    VmUEFork internal constant vm = VmUEFork(0x7109709ECfa91a80626fF3989D68f67F5b1DD12D);

    function _prove(
        string memory rpcEnv,
        uint256 chainId,
        address pool,
        address router,
        address oracle,
        address usdc
    ) internal {
        string memory rpc = vm.envOr(rpcEnv, "");
        if (bytes(rpc).length == 0) {
            vm.skip(true);
            return;
        }
        vm.createSelectFork(rpc);
        require(block.chainid == chainId, "wrong chain");
        require(pool.code.length > 0 && router.code.length > 0 && oracle.code.length > 0, "wiring has no code");
        UniversalExecutor ex =
            new UniversalExecutor(address(this), address(0xB0B), pool, router, oracle, 0);
        ex.setLender(1, pool, 5);
        ex.setAllowedCall(pool, IAavePoolU.liquidationCall.selector, true);
        (uint8 best, uint256 fee) = ex.chooseLender(usdc, 1e6);
        require(best == 1 && fee == 5, "live Aave reserve must be selectable");
    }

    function testForkMainnetUniversalExecutor() public {
        _prove(
            "FORK_RPC_URL_MAINNET",
            1,
            0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2,
            0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45,
            0x54586bE62E3c3580375aE3723C145253060Ca0C2,
            0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48
        );
    }

    function testForkBaseUniversalExecutor() public {
        _prove(
            "FORK_RPC_URL_BASE",
            8453,
            0xA238Dd80C259a72e81d7e4664a9801593F98d1c5,
            0x2626664c2603336E57B271c5C0b26F421741e481,
            0x2Cc0Fc26eD4563A5ce5e8bdcfe1A2878676Ae156,
            0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913
        );
    }

    function testForkArbitrumUniversalExecutor() public {
        _prove(
            "FORK_RPC_URL_ARBITRUM",
            42161,
            0x794a61358D6845594F94dc1DB02A252b5b4814aD,
            0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45,
            0xb56c2F0B653B2e0b10C9b928C8580Ac5Df02C7C7,
            0xaf88d065e77c8cC2239327C5EDb3A432268e5831
        );
    }
}
