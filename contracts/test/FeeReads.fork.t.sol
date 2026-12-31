// SPDX-License-Identifier: MIT
// PURPOSE: Solidity source Fee Reads.fork.t for aave-keeper-base.
pragma solidity ^0.8.24;

/// The two live reads the keeper's fee pricing depends on, against Base itself.
///
/// The TypeScript side parses a WAD fee into bps and prices an L1 fee for a
/// representative payload. Both rest on facts only the chain can prove: that the
/// Vault names a collector that answers, that the collector's percentage is a
/// number a WAD-to-bps conversion can hold, and that the GasPriceOracle at the
/// predeploy prices the payload the keeper will sign.
///
///   FORK_RPC_URL=https://base-rpc.publicnode.com \
///     forge test --match-contract FeeReadsForkTest -vv
///
/// Without `FORK_RPC_URL` every test here is skipped, so the offline suite stays
/// offline.
interface VmFees {
    function envOr(string calldata name, string calldata defaultValue) external returns (string memory);
    function createSelectFork(string calldata urlOrAlias) external returns (uint256);
    function skip(bool skipTest) external;
}

contract FeeReadsForkTest {
    VmFees constant vm = VmFees(address(uint160(uint256(keccak256("hevm cheat code")))));

    /// Balancer V2 Vault on Base: the lender the deployed liquidator calls.
    address constant VAULT = 0xBA12222222228d8Ba445958a75a0704d566BF2C8;
    /// The OP-stack GasPriceOracle predeploy on Base.
    address constant ORACLE = 0x420000000000000000000000000000000000000F;
    /// The deployed FlashLiquidator these two fees are priced for: v4, the live one.
    address constant FLASH_LIQUIDATOR = 0xb157626af1AFC4438222895540Fad665D97C807d;

    /// The policy stop in `src/readiness`/`policy.json`: 10 bps.
    uint256 constant MAX_FLASH_FEE_BPS = 10;
    /// One basis point in WAD, the unit the collector reports.
    uint256 constant BP = 1e14;
    uint256 constant WAD = 1e18;

    /// An EIP-1559 transaction with a liquidate calldata and a zero signature:
    /// the same shape `representativePayload` builds, which cannot be broadcast.
    bytes constant PAYLOAD = hex"02f901d182210580830f4240832dc6c0832625a094b157626af1afc4438222895540fad665d97c807d80b901a4ababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababababc0808080";

    function _fork() internal {
        string memory url = vm.envOr("FORK_RPC_URL", string(""));
        if (bytes(url).length == 0) vm.skip(true);
        vm.createSelectFork(url);
    }

    function _staticCall(address target, bytes memory data) internal view returns (bool ok, bytes memory out) {
        (ok, out) = target.staticcall(data);
    }

    /// The Vault's collector answers, and the fee it reports is a whole-bps value
    /// the keeper can convert: the parser refuses anything above 100%.
    function testForkBalancerFlashFeeIsReadableAndInsideThePolicyStop() public {
        _fork();
        (bool ok, bytes memory out) =
            _staticCall(VAULT, abi.encodeWithSignature("getProtocolFeesCollector()"));
        assertTrue(ok, "the Vault answers getProtocolFeesCollector");
        address collector = abi.decode(out, (address));
        assertTrue(collector != address(0), "the Vault names a fee collector");

        (ok, out) = _staticCall(collector, abi.encodeWithSignature("getFlashLoanFeePercentage()"));
        assertTrue(ok, "the collector answers getFlashLoanFeePercentage");
        uint256 feeWad = abi.decode(out, (uint256));
        assertLe(feeWad, WAD, "a fee above 100% is not a fee, and the parser refuses it");

        // Read today, the fee is inside the 10 bps stop the keeper enforces. If a
        // governance change takes it above, `assess` refuses the trade by name.
        uint256 bps = feeWad / BP;
        emit LogUint("collector", uint256(uint160(collector)));
        emit LogUint("flash fee (bps)", bps);
        assertLe(bps, MAX_FLASH_FEE_BPS, "the live fee is above the policy stop");
    }

    /// The contract the fees are priced for is the deployed one: a fee priced for
    /// an address with no code would pass every unit test and protect nothing.
    function testForkTheLiquidatorTheFeesArePricedForIsDeployed() public {
        _fork();
        assertGt(FLASH_LIQUIDATOR.code.length, 0, "FlashLiquidator has code at the recorded address");
    }

    /// The oracle prices the representative payload, and the number is a plausible
    /// L1 fee: above zero, and far below the fallback ceiling in USD terms.
    function testForkL1FeeOraclePricesTheRepresentativePayload() public {
        _fork();
        (bool ok, bytes memory out) = _staticCall(ORACLE, abi.encodeWithSignature("getL1Fee(bytes)", PAYLOAD));
        assertTrue(ok, "the oracle answers getL1Fee for a typed transaction");
        uint256 wei_ = abi.decode(out, (uint256));
        emit LogUint("l1 fee (wei)", wei_);
        assertGt(wei_, 0, "an unpriced L1 fee would put the daily budget back where it was");
        // 0.01 ETH is three orders of magnitude above a Base L1 fee, so a value
        // this large means the oracle priced something other than a transaction.
        assertLt(wei_, 0.01 ether, "the L1 fee is not plausible for one liquidation");
    }

    event LogUint(string key, uint256 val);

    function assertTrue(bool value, string memory message) internal pure {
        require(value, message);
    }
    function assertGt(uint256 a, uint256 b, string memory message) internal pure {
        require(a > b, message);
    }
    function assertLt(uint256 a, uint256 b, string memory message) internal pure {
        require(a < b, message);
    }
    function assertLe(uint256 a, uint256 b, string memory message) internal pure {
        require(a <= b, message);
    }
}
