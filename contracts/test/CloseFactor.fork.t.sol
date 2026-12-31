// SPDX-License-Identifier: MIT
// PURPOSE: Solidity source Close Factor.fork.t for aave-keeper-base.
pragma solidity ^0.8.24;

import { FlashLiquidator, UniversalLiquidatorBase } from "../FlashLiquidator.sol";

/// The close-factor branch of `_settle`, on a Base fork, with a real flash loan.
///
/// The live Aave Pool has no liquidatable position to hand a test, so the branch
/// is driven by a Pool stub that caps the repay the way the close factor does:
/// it pulls half of `debtToCover`. Everything the branch actually touches is
/// real: the Balancer Vault lends and demands repayment, WETH is the debt asset,
/// and the router is stubbed only to return a chosen amount.
///
///   FORK_RPC_URL=https://base-rpc.publicnode.com \\
///     forge test --match-contract CloseFactorForkTest -vv
///
/// Without `FORK_RPC_URL` every test here is skipped.
interface VmCF {
    function envOr(string calldata name, string calldata defaultValue) external returns (string memory);
    function skip(bool skipTest) external;
    function store(address target, bytes32 slot, bytes32 value) external;
    function createSelectFork(string calldata urlOrAlias) external returns (uint256);
}

interface IERC20CF {
    function balanceOf(address account) external view returns (uint256);
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function approve(address spender, uint256 amount) external returns (bool);
}

/// A plain 18-decimal token for the seized collateral: the branch only moves it.
contract CollateralCF {
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    function mint(address to, uint256 amount) external {
        balanceOf[to] += amount;
    }

    function transfer(address to, uint256 amount) external returns (bool) {
        require(balanceOf[msg.sender] >= amount, "balance");
        balanceOf[msg.sender] -= amount;
        balanceOf[to] += amount;
        return true;
    }

    function transferFrom(address from, address to, uint256 amount) external returns (bool) {
        require(allowance[from][msg.sender] >= amount, "allowance");
        allowance[from][msg.sender] -= amount;
        balanceOf[from] -= amount;
        balanceOf[to] += amount;
        return true;
    }

    function approve(address spender, uint256 amount) external returns (bool) {
        allowance[msg.sender][spender] = amount;
        return true;
    }
}

/// Aave's `liquidationCall` with the close factor: it takes half of what was
/// asked and hands over a fixed amount of collateral.
contract CapPoolCF {
    address public immutable debt;
    address public immutable collateral;
    uint256 public constant SEIZED = 110 ether;

    uint256 public healthFactor = 9e17;

    constructor(address debt_, address collateral_) {
        debt = debt_;
        collateral = collateral_;
    }

    function getUserAccountData(address)
        external
        view
        returns (uint256, uint256, uint256, uint256, uint256, uint256)
    {
        return (0, 0, 0, 0, 0, healthFactor);
    }

    function liquidationCall(address collateralAsset, address debtAsset, address, uint256 debtToCover, bool) external {
        require(debtAsset == debt && collateralAsset == collateral, "wrong pair");
        uint256 capped = debtToCover / 2;
        require(IERC20CF(debt).transferFrom(msg.sender, address(this), capped), "pull failed");
        require(IERC20CF(collateral).transfer(msg.sender, SEIZED), "seize failed");
    }
}

/// Returns exactly the minimum it was given, minus a chosen shortfall.
contract FixedRouterCF {
    address public immutable debt;
    uint256 public shortfall;

    struct ExactInputParams {
        bytes path;
        address recipient;
        uint256 amountIn;
        uint256 amountOutMinimum;
    }

    constructor(address debt_) {
        debt = debt_;
    }

    function setShortfall(uint256 value) external {
        shortfall = value;
    }

    function multicall(uint256, bytes[] calldata data) external returns (bytes[] memory results) {
        bytes memory callData = data[0];
        bytes memory args = new bytes(callData.length - 4);
        for (uint256 i = 0; i < args.length; i++) args[i] = callData[i + 4];
        ExactInputParams memory p = abi.decode(args, (ExactInputParams));
        uint256 out = p.amountOutMinimum > shortfall ? p.amountOutMinimum - shortfall : 0;
        require(IERC20CF(debt).transfer(p.recipient, out), "router transfer failed");
        results = new bytes[](1);
        results[0] = abi.encode(out);
    }
}

contract CloseFactorForkTest {
    VmCF internal constant vm = VmCF(0x7109709ECfa91a80626fF3989D68f67F5b1DD12D);

    address internal constant BALANCER_VAULT = 0xBA12222222228d8Ba445958a75a0704d566BF2C8;
    address internal constant ORACLE = 0x2Cc0Fc26eD4563A5ce5e8bdcfe1A2878676Ae156;
    address internal constant WETH = 0x4200000000000000000000000000000000000006;
    address internal constant HOT_OPERATOR = address(0xB0B);
    uint256 internal constant DEBT = 10 ether;
    uint256 internal constant MIN_PROFIT_BPS = 10;
    /// WETH -> WETH at the 0.05% tier: the stub router ignores the hops.
    bytes internal constant SWAP_PATH = hex"42000000000000000000000000000000000000060001f44200000000000000000000000000000000000006";

    modifier onlyFork() {
        string memory url = vm.envOr("FORK_RPC_URL", string(""));
        if (bytes(url).length == 0) {
            vm.skip(true);
            return;
        }
        vm.createSelectFork(url);
        require(block.chainid == 8453, "FORK_RPC_URL is not a Base fork");
        _;
    }

    /// The scenario: the contract borrows 10 WETH from the live Vault, the Pool
    /// repays with a 50% cap (5), and the swap delivers exactly the minimum it
    /// was handed. The loan is repaid in full from the 5 unspent plus the swap,
    /// and the floor reaches the owner. The Vault holds ~22.7 WETH on Base at this
    /// block, so the loan is sized under that: a bigger one is the Vault saying no.
    function testForkCappedRepayRepaysPrincipalPlusFeeAndDoesNotRevert() public onlyFork {
        (FlashLiquidator liq, CapPoolCF pool, FixedRouterCF router, CollateralCF coll) = _setup(0);
        params(coll);

        uint256 vaultBefore = IERC20CF(WETH).balanceOf(BALANCER_VAULT);

        liq.liquidate(params(coll));

        // The Vault lent 100 and got 100 back: no principal left owed.
        require(IERC20CF(WETH).balanceOf(BALANCER_VAULT) == vaultBefore, "the Vault was left short");
        require(IERC20CF(WETH).balanceOf(address(liq)) == 0, "the contract kept debt");
        require(IERC20CF(WETH).balanceOf(address(pool)) == 5 ether, "the cap was not applied");
        // minOut = 10 owed + 0.005 floor - 5 unspent = 5.005.
        require(IERC20CF(WETH).balanceOf(address(this)) == 0.005 ether, "the floor did not reach the owner");
        require(router.shortfall() == 0, "the router was scripted to under-deliver");
    }

    /// The same cap with a route that returns 1 WETH less than the minimum: the
    /// unspent loan plus the swap cannot return principal plus fee, so the call
    /// reverts with the contract's own named error, not a token failure.
    function testForkCappedRepayThatCannotCoverPrincipalPlusFeeRevertsWithTheNamedReason() public onlyFork {
        (FlashLiquidator liq, , , CollateralCF coll) = _setup(0.01 ether);

        (bool ok, bytes memory data) = address(liq).call(
            abi.encodeWithSelector(FlashLiquidator.liquidate.selector, params(coll))
        );
        require(!ok, "a short capped repay settled");
        require(bytes4(data) == UniversalLiquidatorBase.RepayShortfall.selector, "not the named shortfall");
        (uint256 available, uint256 required) = abi.decode(_tail(data), (uint256, uint256));
        // 5 unspent + 4.995 swapped = 9.995 against the 10 owed.
        require(available == 9.995 ether, "wrong available amount");
        require(required == DEBT, "wrong required amount");
    }

    /// Deploys the source under test with the live Vault and the stubs.
    function _setup(uint256 shortfall)
        internal
        returns (FlashLiquidator liq, CapPoolCF pool, FixedRouterCF router, CollateralCF coll)
    {
        coll = new CollateralCF();
        pool = new CapPoolCF(WETH, address(coll));
        router = new FixedRouterCF(WETH);
        router.setShortfall(shortfall);
        // The Pool hands over collateral it must already hold.
        coll.mint(address(pool), 1_000 ether);
        // The route's output comes from the router's own balance, as a pool would.
        _fund(address(router), 1_000 ether);
        liq = new FlashLiquidator(
            address(this),
            HOT_OPERATOR,
            BALANCER_VAULT,
            address(pool),
            address(router),
            ORACLE,
            MIN_PROFIT_BPS
        );
        // A fresh deployment on the fork: the owner allows the packed path the
        // keeper would build. The live contract's allowlist is not touched.
        liq.setPathAllowed(SWAP_PATH, true);
        liq.setMaxLoan(WETH, type(uint256).max);
        liq.setMaxGasPrice(type(uint256).max);
    }

    function params(CollateralCF coll) internal view returns (UniversalLiquidatorBase.Params memory) {
        return
            UniversalLiquidatorBase.Params({
                collateralAsset: address(coll),
                debtAsset: WETH,
                user: address(0xBEEF),
                debtToCover: DEBT,
                swapPath: SWAP_PATH,
                deadline: block.timestamp + 120
            });
    }

    /// WETH9 stores balances at slot 3; searching makes the test independent of
    /// that assumption rather than silently wrong if it ever changes.
    function _fund(address who, uint256 amount) internal {
        for (uint256 slot = 0; slot < 10; slot++) {
            vm.store(WETH, keccak256(abi.encode(who, slot)), bytes32(amount));
            if (IERC20CF(WETH).balanceOf(who) == amount) return;
        }
        revert("could not locate the WETH balance slot");
    }

    function _tail(bytes memory data) internal pure returns (bytes memory payload) {
        if (data.length <= 4) return hex"";
        payload = new bytes(data.length - 4);
        for (uint256 i = 0; i < payload.length; i++) payload[i] = data[i + 4];
    }
}
