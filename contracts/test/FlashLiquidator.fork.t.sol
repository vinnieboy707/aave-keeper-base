// SPDX-License-Identifier: MIT
// PURPOSE: Solidity source Flash Liquidator.fork.t for aave-keeper-base.
pragma solidity ^0.8.24;

import { FlashLiquidator } from "../FlashLiquidator.sol";

// No forge-std: the few cheatcodes needed are declared here, so the fork suite
// adds no dependency that could change under it.
interface Vm {
    function envOr(string calldata name, string calldata defaultValue) external returns (string memory);
    function skip(bool skipTest) external;
    function store(address target, bytes32 slot, bytes32 value) external;
}

interface IERC20Like {
    function balanceOf(address account) external view returns (uint256);
    function transfer(address to, uint256 amount) external returns (bool);
}

interface IBalancerVaultLike {
    function flashLoan(
        address recipient,
        address[] calldata tokens,
        uint256[] calldata amounts,
        bytes calldata userData
    ) external;

    function getProtocolFeesCollector() external view returns (address);
}

interface IAaveOracleLike {
    function getAssetPrice(address asset) external view returns (uint256);
}

/// Borrows, then repays inside the callback, funded in advance by a storage
/// write. It proves the live Vault lends and demands repayment exactly as the
/// contract expects, without needing a liquidatable position on the fork.
contract FlashProbe {
    address public immutable vault;
    address public immutable weth;
    bool public called;
    uint256 public borrowed;

    constructor(address vault_, address weth_) {
        vault = vault_;
        weth = weth_;
    }

    function receiveFlashLoan(
        address[] calldata,
        uint256[] calldata amounts,
        uint256[] calldata feeAmounts,
        bytes calldata
    ) external {
        require(msg.sender == vault, "callback from a non-vault caller");
        called = true;
        borrowed = amounts[0];
        require(IERC20Like(weth).transfer(vault, amounts[0] + feeAmounts[0]), "repayment failed");
    }
}

contract FlashLiquidatorForkTest {
    /// The hot key the fork suite hands liquidations to. The test contract is the
    /// deployer and the owner; the operator is a different address, as on a real
    /// deployment.
    address internal constant HOT_OPERATOR = address(0xB0B);

    Vm internal constant vm = Vm(0x7109709ECfa91a80626fF3989D68f67F5b1DD12D);

    address internal constant BALANCER_VAULT = 0xBA12222222228d8Ba445958a75a0704d566BF2C8;
    address internal constant AAVE_POOL = 0xA238Dd80C259a72e81d7e4664a9801593F98d1c5;
    address internal constant SWAP_ROUTER = 0x2626664c2603336E57B271c5C0b26F421741e481;
    address internal constant AAVE_ORACLE = 0x2Cc0Fc26eD4563A5ce5e8bdcfe1A2878676Ae156;
    address internal constant WETH = 0x4200000000000000000000000000000000000006;
    uint256 internal constant MIN_PROFIT_BPS = 500;

    modifier onlyFork() {
        if (bytes(vm.envOr("FORK_RPC_URL", string(""))).length == 0) {
            vm.skip(true);
            return;
        }
        require(block.chainid == 8453, "FORK_RPC_URL is not a Base fork");
        _;
    }

    /// The constructor must land on code that answers the exact ABI the keeper
    /// signs against, with owner and operator both set to the deployer.
    function testLiveWiringAndRoles() public onlyFork {
        FlashLiquidator liquidator =
            new FlashLiquidator(
                address(this),
                HOT_OPERATOR,
                BALANCER_VAULT,
                AAVE_POOL,
                SWAP_ROUTER,
                AAVE_ORACLE,
                MIN_PROFIT_BPS
            );

        require(liquidator.owner() == address(this), "owner is not the constructor argument");
        require(liquidator.operator() == HOT_OPERATOR, "operator is not the constructor argument");
        require(!liquidator.paused(), "deployed paused");
        require(liquidator.minProfitBps() == MIN_PROFIT_BPS, "profit floor was not set");
        require(liquidator.pending() == bytes32(0), "a pending hash survived deployment");
        // The public getters return interface types, so compare addresses.
        require(address(liquidator.vault()) == BALANCER_VAULT, "vault wiring");
        require(address(liquidator.pool()) == AAVE_POOL, "pool wiring");
        require(address(liquidator.router()) == SWAP_ROUTER, "router wiring");
        require(address(liquidator.oracle()) == AAVE_ORACLE, "oracle wiring");
        // The floor is priced from the live oracle, so that feed must answer.
        require(IAaveOracleLike(AAVE_ORACLE).getAssetPrice(WETH) > 0, "oracle returned no WETH price");

        require(BALANCER_VAULT.code.length > 0, "no code at the Balancer Vault");
        require(AAVE_POOL.code.length > 0, "no code at the Aave Pool");
        require(SWAP_ROUTER.code.length > 0, "no code at the Uniswap router");
        require(WETH.code.length > 0, "no code at WETH");

        // The Vault answers a getter the keeper's integration depends on; an ABI
        // drift here would show up as a failed flash loan at send time.
        address feesCollector = IBalancerVaultLike(BALANCER_VAULT).getProtocolFeesCollector();
        require(feesCollector != address(0), "vault returned no fee collector");

        (bool ok, bytes memory data) = AAVE_POOL.staticcall(abi.encodeWithSignature("getReservesList()"));
        require(ok, "pool does not answer getReservesList");
        address[] memory reserves = abi.decode(data, (address[]));
        require(reserves.length >= 10, "pool returned an implausible reserve count");
    }

    /// A real flash loan from the live Vault, borrowed and repaid in one call.
    function testLiveBalancerFlashLoanRoundTrip() public onlyFork {
        FlashProbe probe = new FlashProbe(BALANCER_VAULT, WETH);
        _fund(address(probe), 2 ether);

        address[] memory tokens = new address[](1);
        tokens[0] = WETH;
        uint256[] memory amounts = new uint256[](1);
        amounts[0] = 1 ether;

        IBalancerVaultLike(BALANCER_VAULT).flashLoan(address(probe), tokens, amounts, "");

        require(probe.called(), "the Vault never called back");
        require(probe.borrowed() == 1 ether, "wrong amount lent");
        require(IERC20Like(WETH).balanceOf(address(probe)) <= 2 ether, "probe gained value from a loan");
    }

    /// Finds WETH9's balance slot by writing candidates until balanceOf agrees.
    /// WETH9 stores balances at slot 3; searching makes the test independent of
    /// that assumption rather than silently wrong if it ever changes.
    function _fund(address who, uint256 amount) internal {
        for (uint256 slot = 0; slot < 10; slot++) {
            vm.store(WETH, keccak256(abi.encode(who, slot)), bytes32(amount));
            if (IERC20Like(WETH).balanceOf(who) == amount) return;
        }
        revert("could not locate the WETH balance slot");
    }
}
