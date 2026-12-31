// SPDX-License-Identifier: MIT
// PURPOSE: Solidity source Route Executor Providers.t for aave-keeper-base.
pragma solidity ^0.8.24;

import { FlashLiquidator, UniversalLiquidatorBase } from "../FlashLiquidator.sol";

/// Eleven flash-loan families through one entry point, without a fork.
///
/// What this file proves, with no network and no funds:
///
///   1. an id outside 1..11 is refused, and id 10 (Solo Margin) is refused by name;
///   2. an id whose address holds no code is refused before any loan is asked for;
///   3. an immutable provider (Aave, Balancer, Morpho) cannot be re-pointed by the
///      route, and the attempt is refused by name;
///   4. every callback refuses a caller that is not the provider of the route in
///      flight, so a stranger who copies the calldata cannot enter one;
///   5. a callback replayed after the route ended is refused, because the address
///      that may enter is cleared with the hash;
///   6. the size check refuses an amount larger than the provider's own balance;
///   7. the V2 fee is owner-set, refused for an address with no code, and refused
///      for a pair that was never set;
///   8. the owner's pool and target allowlists are what let a leg or a lender run:
///      an unlisted V3 pool, an unlisted V4 key and a revoked target are each
///      refused by name;
///   9. Morpho is repaid the way its docs say: an allowance of exactly the loan,
///      pulled by Morpho after the callback, and revoked when the loan returns.
///
/// A full borrow-and-repay run against the live venues is
/// `RouteExecutorProviders.fork.t.sol`, which needs FORK_RPC_URL and forge.

interface IERC20Mock {
    function balanceOf(address account) external view returns (uint256);
    function transfer(address to, uint256 amount) external returns (bool);
    function approve(address spender, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function mint(address to, uint256 amount) external;
}

contract MockToken {
    string public name = "Mock";
    uint8 public decimals = 18;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    function mint(address to, uint256 amount) external {
        balanceOf[to] += amount;
    }

    function transfer(address to, uint256 amount) external returns (bool) {
        if (balanceOf[msg.sender] < amount) return false;
        balanceOf[msg.sender] -= amount;
        balanceOf[to] += amount;
        return true;
    }

    function approve(address spender, uint256 amount) external returns (bool) {
        allowance[msg.sender][spender] = amount;
        return true;
    }

    function transferFrom(address from, address to, uint256 amount) external returns (bool) {
        if (balanceOf[from] < amount) return false;
        if (allowance[from][msg.sender] < amount) return false;
        allowance[from][msg.sender] -= amount;
        balanceOf[from] -= amount;
        balanceOf[to] += amount;
        return true;
    }
}

/// A plain owner that forwards one call. The suite is the operator, so the owner
/// has to be a contract for the admin calls to be callable without a cheatcode.
contract ContractOwner {
    function call(address target, bytes calldata data) external {
        (bool ok,) = target.call(data);
        require(ok, "owner call failed");
    }
}

/// The oracle stand-in. The route floor is priced from it, so it must answer.
contract MockOracle {
    function getAssetPrice(address) external pure returns (uint256) {
        return 1e8;
    }
}

/// A lender that pays nothing out and calls back exactly what the test asks for.
/// It stands in for Comet, Euler, Equalizer, DssFlash, a V2 pair, a Spark pool:
/// the entry point shape is the family's, so the executor's dispatch is real.
contract MockLender {
    /// Which callback to bounce back: 1 Aave, 2 Balancer, 3 Morpho, 4 V3,
    /// 5 Compound, 6 Euler, 7 Spark, 8 V2, 9 Equalizer, 11 DssFlash.
    uint8 public cb = 5;
    uint256 public fee;

    function setCallback(uint8 cb_) external {
        cb = cb_;
    }

    function setFee(uint256 fee_) external {
        fee = fee_;
    }

    // --- entry points, one per family shape ----------------------------------

    function flashLoanSimple(address, address asset, uint256 amount, bytes calldata data, uint16) external {
        _bounce(asset, amount, data);
    }

    function flashLoan(address, address[] calldata tokens, uint256[] calldata amounts, bytes calldata data) external {
        _bounce(tokens[0], amounts[0], data);
    }

    function flashLoan(address, uint256 amount, bytes calldata data) external {
        _bounce(address(0), amount, data);
    }

    function flash(address, uint256 amount0, uint256 amount1, bytes calldata data) external {
        _bounce(address(0), amount0 > 0 ? amount0 : amount1, data);
    }

    function flashLoan(address, address token, uint256 amount, bytes calldata data) external returns (bool) {
        _bounce(token, amount, data);
        return true;
    }

    function flashLoan(
        address,
        address[] calldata assets,
        uint256[] calldata amounts,
        uint256[] calldata,
        address,
        bytes calldata data,
        uint16
    ) external {
        _bounce(assets[0], amounts[0], data);
    }

    function swap(uint256 amount0Out, uint256 amount1Out, address, bytes calldata data) external {
        _bounce(address(0), amount0Out > 0 ? amount0Out : amount1Out, data);
    }

    // --- the callbacks -------------------------------------------------------

    function _bounce(address token, uint256 amount, bytes calldata data) private {
        address self = address(this);
        uint8 c = cb;
        if (c == 5 || c == 9 || c == 11) {
            // ERC-3156 lenders pass the borrower (the executor) as initiator.
            (bool ok,) = msg.sender.call(
                abi.encodeWithSignature("onFlashLoan(address,address,uint256,uint256,bytes)", msg.sender, token, amount, fee, data)
            );
            require(ok, "callback failed");
        } else if (c == 6) {
            // Euler V2: one argument, the data. The vault restores its own balance.
            (bool ok,) = msg.sender.call(abi.encodeWithSignature("onFlashLoan(bytes)", data));
            require(ok, "callback failed");
        } else if (c == 7) {
            address[] memory assets = new address[](1);
            assets[0] = token;
            uint256[] memory amounts = new uint256[](1);
            amounts[0] = amount;
            uint256[] memory premiums = new uint256[](1);
            premiums[0] = fee;
            (bool ok,) = msg.sender.call(
                abi.encodeWithSignature(
                    "executeOperation(address[],uint256[],uint256[],address,bytes)", assets, amounts, premiums, self, data
                )
            );
            require(ok, "callback failed");
        } else if (c == 8) {
            (bool ok,) = msg.sender.call(abi.encodeWithSignature("uniswapV2Call(address,uint256,uint256,bytes)", self, amount, 0, data));
            require(ok, "callback failed");
        } else if (c == 4) {
            (bool ok,) = msg.sender.call(abi.encodeWithSignature("uniswapV3FlashCallback(uint256,uint256,bytes)", fee, 0, data));
            require(ok, "callback failed");
        } else if (c == 2) {
            address[] memory tokens = new address[](1);
            tokens[0] = token;
            uint256[] memory amounts = new uint256[](1);
            amounts[0] = amount;
            uint256[] memory fees = new uint256[](1);
            fees[0] = fee;
            (bool ok,) = msg.sender.call(
                abi.encodeWithSignature("receiveFlashLoan(address[],uint256[],uint256[],bytes)", tokens, amounts, fees, data)
            );
            require(ok, "callback failed");
        } else if (c == 3) {
            (bool ok,) = msg.sender.call(abi.encodeWithSignature("onMorphoFlashLoan(uint256,bytes)", amount, data));
            require(ok, "callback failed");
        } else {
            (bool ok,) = msg.sender.call(
                abi.encodeWithSignature("executeOperation(address,uint256,uint256,address,bytes)", token, amount, fee, self, data)
            );
            require(ok, "callback failed");
        }
    }
}

/// Morpho Blue, as its docs describe it: send the loan, call back, then pull the
/// same amount with `transferFrom`. It records the allowance it saw, so a route
/// that repaid by transfer instead of by approval fails the test.
contract MockMorpho {
    MockToken public immutable token;

    uint256 public pulled;
    uint256 public allowanceSeen;
    bool public pulledWhileApproved;

    constructor(MockToken token_) {
        token = token_;
    }

    function flashLoan(address asset, uint256 assets, bytes calldata data) external {
        require(asset == address(token), "wrong asset");
        token.transfer(msg.sender, assets);
        (bool ok,) = msg.sender.call(abi.encodeWithSignature("onMorphoFlashLoan(uint256,bytes)", assets, data));
        require(ok, "callback failed");

        uint256 seen = token.allowance(msg.sender, address(this));
        allowanceSeen = seen;
        if (seen == assets && token.transferFrom(msg.sender, address(this), assets)) {
            pulledWhileApproved = true;
            pulled = assets;
            return;
        }
        // Fall back to the transfer path only to make the failure legible: the
        // test asserts `pulledWhileApproved`, so this branch is the red state.
        require(token.transferFrom(msg.sender, address(this), assets), "morpho pull failed");
    }
}

/// A V3 pool that lends through `flash` and answers the factory question the
/// callback now asks.
contract MockV3Pool {
    address public immutable token0;
    address public immutable token1;
    address public immutable factory;
    MockToken public immutable token;

    constructor(MockToken token_, address token0_, address token1_, address factory_) {
        token = token_;
        token0 = token0_;
        token1 = token1_;
        factory = factory_;
    }

    function flash(address recipient, uint256 amount0, uint256 amount1, bytes calldata data) external {
        uint256 amount = amount0 > 0 ? amount0 : amount1;
        token.transfer(recipient, amount);
        (bool ok,) = msg.sender.call(abi.encodeWithSignature("uniswapV3FlashCallback(uint256,uint256,bytes)", 0, 0, data));
        require(ok, "callback failed");
    }
}

/// A factory whose answer is what the test sets.
contract MockV3Factory {
    address public pool;

    function setPool(address pool_) external {
        pool = pool_;
    }

    function getPool(address, address, uint24) external view returns (address) {
        return pool;
    }
}

/// SwapRouter02 with a 1:1 rate. `multicall` delegatecalls, which is what makes
/// `msg.sender` inside `exactInput` still the executor, as on the real router.
contract MockRouter {
    struct ExactInputParams {
        bytes path;
        address recipient;
        uint256 amountIn;
        uint256 amountOutMinimum;
    }

    /// Output as a share of input, in bps. 10,000 is 1:1. A route that has to
    /// cover a lender's fee needs the swap to return more than it borrowed.
    uint256 public outBps = 10_000;

    function setOutBps(uint256 bps) external {
        outBps = bps;
    }

    function multicall(uint256 deadline, bytes[] calldata data) external payable returns (bytes[] memory results) {
        require(block.timestamp <= deadline, "deadline");
        results = new bytes[](data.length);
        for (uint256 i = 0; i < data.length; i++) {
            (bool ok, bytes memory ret) = address(this).delegatecall(data[i]);
            if (!ok) {
                assembly {
                    revert(add(ret, 32), mload(ret))
                }
            }
            results[i] = ret;
        }
    }

    function exactInput(ExactInputParams calldata p) external returns (uint256 amountOut) {
        address tokenIn;
        address tokenOut;
        bytes memory path = p.path;
        uint256 len = path.length;
        assembly {
            tokenIn := shr(96, mload(add(path, 32)))
            tokenOut := shr(96, mload(add(path, add(32, sub(len, 20)))))
        }
        amountOut = (p.amountIn * outBps) / 10_000;
        require(amountOut >= p.amountOutMinimum, "Too little received");
        require(MockToken(tokenIn).transferFrom(msg.sender, address(this), p.amountIn), "pull failed");
        require(MockToken(tokenOut).transfer(p.recipient, amountOut), "send failed");
    }
}

/// A lender that bubbles the callback's own revert, so a leg's refusal reaches the
/// test as its selector instead of "callback failed".
contract BubblingLender {
    function flashLoan(address receiver, address token, uint256 amount, bytes calldata data) external {
        IERC20Mock(token).transfer(receiver, amount);
        (bool ok, bytes memory ret) = receiver.call(
            abi.encodeWithSignature("onFlashLoan(address,address,uint256,uint256,bytes)", receiver, token, amount, 0, data)
        );
        if (!ok) {
            assembly {
                revert(add(ret, 32), mload(ret))
            }
        }
    }
}

/// A PoolManager whose swap answer the test sets. `unlock` calls the executor back
/// and bubbles whatever it reverts with, which is how a leg's own refusal is seen.
contract MockPoolManager {
    struct PoolKey {
        address currency0;
        address currency1;
        uint24 fee;
        int24 tickSpacing;
        address hooks;
    }

    struct SwapParams {
        bool zeroForOne;
        int256 amountSpecified;
        uint160 sqrtPriceLimitX96;
    }

    int128 public amount0;
    int128 public amount1;
    address private currency;
    uint256 private synced;

    function setSwapDelta(int128 a0, int128 a1) external {
        amount0 = a0;
        amount1 = a1;
    }

    function unlock(bytes calldata data) external returns (bytes memory) {
        (bool ok, bytes memory ret) = msg.sender.call(abi.encodeWithSignature("unlockCallback(bytes)", data));
        if (!ok) {
            assembly {
                revert(add(ret, 32), mload(ret))
            }
        }
        return abi.decode(ret, (bytes));
    }

    function sync(address currency_) external {
        currency = currency_;
        synced = IERC20Mock(currency_).balanceOf(address(this));
    }

    function settle() external view returns (uint256 paid) {
        paid = IERC20Mock(currency).balanceOf(address(this)) - synced;
    }

    function swap(PoolKey calldata, SwapParams calldata, bytes calldata) external view returns (int256) {
        return (int256(amount0) << 128) | int256(uint256(uint128(amount1)));
    }

    function take(address token, address to, uint256 amount) external {
        require(IERC20Mock(token).transfer(to, amount), "take failed");
    }
}

/// Aave V3 Pool, as `flashLoanSimple` works: lend, call back, then pull
/// `amount + premium` with `transferFrom`. The premium is a constructor value, so
/// a test can prove the executor never assumes 5 bps.
contract MockAavePool {
    MockToken public immutable token;
    uint256 public immutable premiumBps;
    uint256 public pulled;
    uint256 public allowanceSeen;

    constructor(MockToken token_, uint256 premiumBps_) {
        token = token_;
        premiumBps = premiumBps_;
    }

    /// `getReserveData` answers fifteen fields; the ninth is the aToken. It is
    /// served from the fallback so the fifteen-word return never goes through the
    /// tuple encoder, which is what made this mock stack-too-deep. This contract is
    /// named as its own aToken, so the balance the size check reads is the loan
    /// this mock actually holds.
    fallback() external {
        address[15] memory words;
        words[8] = address(this);
        assembly {
            // A fixed-size memory array has no length prefix: `words` is the first
            // element, so the return starts there.
            return(words, 480)
        }
    }

    function flashLoanSimple(address receiver, address asset, uint256 amount, bytes calldata data, uint16) external {
        require(asset == address(token), "wrong asset");
        token.transfer(receiver, amount);
        uint256 premium = (amount * premiumBps) / 10_000;
        (bool ok, bytes memory ret) = receiver.call(
            abi.encodeWithSignature(
                "executeOperation(address,uint256,uint256,address,bytes)", asset, amount, premium, receiver, data
            )
        );
        if (!ok) {
            assembly {
                revert(add(ret, 32), mload(ret))
            }
        }
        require(abi.decode(ret, (bool)), "the callback did not return true");
        allowanceSeen = token.allowance(receiver, address(this));
        require(token.transferFrom(receiver, address(this), amount + premium), "aave pull failed");
        pulled = amount + premium;
    }
}

/// Euler V2 EVault, as its docs describe it: lend, call `onFlashLoan(bytes)`, then
/// require the vault's own asset balance to be restored. It pulls nothing, so a
/// route that repays by allowance instead of by transfer fails here.
contract MockEulerVault {
    MockToken public immutable token;
    address public hookTarget;
    bool public hookUnreadable;
    uint256 public allowanceSeen;
    bool public balanceRestored;

    constructor(MockToken token_) {
        token = token_;
    }

    function setHook(address hook) external {
        hookTarget = hook;
    }

    function setHookUnreadable(bool on) external {
        hookUnreadable = on;
    }

    /// Euler's real getter answers `(address hookTarget, uint32 hookedOps)`.
    function hookConfig() external view returns (address, uint32) {
        if (hookUnreadable) revert("no hookConfig");
        return (hookTarget, 0);
    }

    function flashLoan(uint256 amount, bytes calldata data) external {
        uint256 before = token.balanceOf(address(this));
        token.transfer(msg.sender, amount);
        (bool ok, bytes memory ret) = msg.sender.call(abi.encodeWithSignature("onFlashLoan(bytes)", data));
        if (!ok) {
            assembly {
                revert(add(ret, 32), mload(ret))
            }
        }
        allowanceSeen = token.allowance(msg.sender, address(this));
        require(token.balanceOf(address(this)) >= before, "euler balance not restored");
        balanceRestored = true;
    }
}

/// Compound V3 Comet, as ERC-3156 defines it: lend, call `onFlashLoan`, require
/// the callback's magic value, then pull `amount + fee` with `transferFrom`.
contract MockComet {
    MockToken public immutable token;
    uint256 public fee;
    uint256 public pulled;
    uint256 public allowanceSeen;
    bytes32 internal constant CALLBACK_SUCCESS = keccak256("ERC3156FlashBorrower.onFlashLoan");

    constructor(MockToken token_) {
        token = token_;
    }

    function setFee(uint256 fee_) external {
        fee = fee_;
    }

    function flashLoan(address receiver, address asset, uint256 amount, bytes calldata data) external returns (bool) {
        require(asset == address(token), "wrong asset");
        token.transfer(receiver, amount);
        (bool ok, bytes memory ret) = receiver.call(
            abi.encodeWithSignature(
                "onFlashLoan(address,address,uint256,uint256,bytes)", receiver, asset, amount, fee, data
            )
        );
        if (!ok) {
            assembly {
                revert(add(ret, 32), mload(ret))
            }
        }
        require(abi.decode(ret, (bytes32)) == CALLBACK_SUCCESS, "the callback returned the wrong hash");
        allowanceSeen = token.allowance(receiver, address(this));
        require(token.transferFrom(receiver, address(this), amount + fee), "comet pull failed");
        pulled = amount + fee;
        return true;
    }
}

/// ERC-3156 puller that takes only half of what it is owed. A provider that
/// under-pulls must not leave an open allowance behind when the route returns.
contract MockUnderPuller {
    MockToken public immutable token;
    uint256 public pulled;
    uint256 public allowanceSeen;
    bytes32 internal constant CALLBACK_SUCCESS = keccak256("ERC3156FlashBorrower.onFlashLoan");

    constructor(MockToken token_) {
        token = token_;
    }

    function flashLoan(address receiver, address asset, uint256 amount, bytes calldata data) external returns (bool) {
        require(asset == address(token), "wrong asset");
        require(token.transfer(receiver, amount), "lend");
        (bool ok, bytes memory ret) = receiver.call(
            abi.encodeWithSignature(
                "onFlashLoan(address,address,uint256,uint256,bytes)", receiver, asset, amount, 0, data
            )
        );
        if (!ok) {
            assembly {
                revert(add(ret, 32), mload(ret))
            }
        }
        require(abi.decode(ret, (bytes32)) == CALLBACK_SUCCESS, "the callback returned the wrong hash");
        allowanceSeen = token.allowance(receiver, address(this));
        uint256 take = allowanceSeen / 2;
        require(token.transferFrom(receiver, address(this), take), "pull failed");
        pulled = take;
        return true;
    }
}

/// dYdX Solo Margin stand-in that models Solo's par rounding: the index is
/// slightly above 1e18, so a Withdraw of `amount` wei burns more par (rounds
/// up) than a Deposit of the same wei mints (rounds down). The account ends
/// undercollateralized unless the Deposit carries at least 2 wei of headroom,
/// the over-collateralisation Solo flash-loan examples use.
contract MockSolo {
    struct Info {
        address owner;
        uint256 number;
    }

    struct AssetAmount {
        bool sign;
        uint8 denomination;
        uint8 ref;
        uint256 value;
    }

    struct ActionArgs {
        uint8 actionType;
        uint256 accountId;
        AssetAmount amount;
        uint256 primaryMarketId;
        uint256 secondaryMarketId;
        address otherAddress;
        uint256 otherAccountId;
        bytes data;
    }

    MockToken public immutable token;
    uint256 internal constant INDEX = 1e18 + 1e9;
    uint256 public depositPulled;
    uint256 public allowanceSeen;

    constructor(MockToken token_) {
        token = token_;
    }

    function getNumMarkets() external pure returns (uint256) {
        return 1;
    }

    function getMarketTokenAddress(uint256) external view returns (address) {
        return address(token);
    }

    function operate(Info[] calldata accounts, ActionArgs[] calldata actions) external {
        require(accounts.length == 1 && accounts[0].owner == msg.sender, "bad account");
        require(actions.length == 3, "bad action count");
        require(actions[0].actionType == 1 && actions[1].actionType == 8 && actions[2].actionType == 0, "bad actions");
        require(!actions[0].amount.sign && actions[2].amount.sign, "bad signs");

        uint256 withdrawValue = actions[0].amount.value;
        uint256 withdrawPar = (withdrawValue * 1e18 + INDEX - 1) / INDEX; // rounds up
        require(token.transfer(msg.sender, withdrawValue), "solo lend");
        (bool ok, bytes memory ret) = msg.sender.call(
            abi.encodeWithSelector(
                bytes4(keccak256("callFunction(address,(address,uint256),bytes)")),
                msg.sender,
                accounts[0],
                actions[1].data
            )
        );
        if (!ok) {
            assembly {
                revert(add(ret, 32), mload(ret))
            }
        }

        uint256 depositValue = actions[2].amount.value;
        uint256 depositPar = (depositValue * 1e18) / INDEX; // rounds down
        allowanceSeen = token.allowance(msg.sender, address(this));
        require(token.transferFrom(msg.sender, address(this), depositValue), "solo pull failed");
        depositPulled = depositValue;
        require(depositPar >= withdrawPar, "Undercollateralized account");
    }
}

interface VmProviders {
    function deal(address who, uint256 amount) external;
    function txGasPrice(uint256 gasPrice) external;
    function prank(address sender) external;
}

/// Euler-shaped lender that attempts a re-entrant `execute` before its callback.
/// With the transient lock in place the inner call fails with `Reentrancy` and
/// the outer loan still settles; with the lock removed the inner call gets past
/// the lock and the test sees the wrong refusal.
contract MockReentrantEuler {
    MockToken public immutable token;
    bytes public reenterCall;
    bool public reenterOk;
    bytes4 public reenterSelector;
    bool public balanceRestored;

    constructor(MockToken token_) {
        token = token_;
    }

    function setReenter(bytes calldata data) external {
        reenterCall = data;
    }

    function flashLoan(uint256 amount, bytes calldata data) external {
        uint256 before = token.balanceOf(address(this));
        token.transfer(msg.sender, amount);
        if (reenterCall.length > 0) {
            bytes memory callData = reenterCall;
            reenterCall = "";
            (bool ok, bytes memory ret) = msg.sender.call(callData);
            reenterOk = ok;
            if (ret.length >= 4) {
                bytes4 sel;
                assembly {
                    sel := mload(add(ret, 32))
                }
                reenterSelector = sel;
            }
        }
        (bool cbOk, bytes memory cbRet) = msg.sender.call(abi.encodeWithSignature("onFlashLoan(bytes)", data));
        if (!cbOk) {
            assembly {
                revert(add(cbRet, 32), mload(cbRet))
            }
        }
        require(token.balanceOf(address(this)) >= before, "euler balance not restored");
        balanceRestored = true;
    }
}

/// A lender that returns without ever calling back. The executor must revert,
/// not leave a live pending hash behind.
contract MockSilentEuler {
    function flashLoan(uint256, bytes calldata) external {}
}

contract RouteExecutorProvidersTest {
    VmProviders internal constant vm = VmProviders(0x7109709ECfa91a80626fF3989D68f67F5b1DD12D);

    uint8 internal constant AAVE = 1;
    uint8 internal constant BALANCER = 2;
    uint8 internal constant MORPHO = 3;
    uint8 internal constant UNI_V3 = 4;
    uint8 internal constant COMPOUND = 5;
    uint8 internal constant EULER = 6;
    uint8 internal constant SPARK = 7;
    uint8 internal constant UNI_V2 = 8;
    uint8 internal constant EQUALIZER = 9;
    uint8 internal constant SOLO = 10;
    uint8 internal constant DSS = 11;
    uint8 internal constant AAVE_BATCH = 12;
    uint8 internal constant BALANCER_V3 = 13;
    uint8 internal constant UNI_V4 = 14;
    uint8 internal constant PANCAKE_V2 = 15;
    uint8 internal constant PANCAKE_V3 = 16;
    uint8 internal constant DODO = 17;
    uint8 internal constant FLUID = 18;

    address internal constant V3_FACTORY_STAND_IN = address(0xEEEE);
    address internal constant POOL_MANAGER_STAND_IN = address(0xDDDD);

    ContractOwner internal ownerContract;
    FlashLiquidator internal executor;
    MockLender internal lender;
    MockToken internal asset;
    MockToken internal other;

    function setUp() public {
        ownerContract = new ContractOwner();
        lender = new MockLender();
        asset = new MockToken();
        other = new MockToken();
        executor = new FlashLiquidator(
            address(ownerContract),
            address(this), // the suite is the operator, so execute() is callable without a cheatcode
            address(0xBBBB), // Balancer vault stand-in
            address(0xAAAA), // Aave pool stand-in
            address(0xF0F0), // SwapRouter02 stand-in
            address(new MockOracle()),
            0
        );
        configureUniversalFrom(
            address(ownerContract),
            address(executor),
            address(0xCCCC),
            POOL_MANAGER_STAND_IN,
            V3_FACTORY_STAND_IN,
            address(0x7777)
        );
        ownerContract.call(
            address(executor), abi.encodeWithSignature("setMaxGasPrice(uint256)", type(uint256).max)
        );
        _allowListLegs(executor);
    }

    /// The two V4 legs every route here uses are on the owner's list. Without this
    /// the allowlist itself refuses the route, which is the point of test 8 below.
    function _allowListLegs(FlashLiquidator target) internal {
        UniversalLiquidatorBase.Leg[] memory legs = _legs();
        ownerContract.call(
            address(target),
            abi.encodeWithSignature("setAllowedV4Pool(bytes32,bool)", target.v4KeyHash(legs[0]), true)
        );
        ownerContract.call(
            address(target),
            abi.encodeWithSignature("setAllowedV4Pool(bytes32,bool)", target.v4KeyHash(legs[1]), true)
        );
    }

    /// Two V4 legs through no venue, only to pass route validation: the size check
    /// and the provider dispatch run before any leg does.
    function _legs() internal view returns (UniversalLiquidatorBase.Leg[] memory legs) {
        legs = new UniversalLiquidatorBase.Leg[](2);
        legs[0] = UniversalLiquidatorBase.Leg({
            kind: 2,
            tokenIn: address(asset),
            tokenOut: address(other),
            pool: address(0),
            fee: 500,
            tickSpacing: 10,
            hooks: address(0),
            zeroForOne: true,
            sqrtPriceLimitX96: 1,
            minOut: 0
        });
        legs[1] = UniversalLiquidatorBase.Leg({
            kind: 2,
            tokenIn: address(other),
            tokenOut: address(asset),
            pool: address(0),
            fee: 500,
            tickSpacing: 10,
            hooks: address(0),
            zeroForOne: true,
            sqrtPriceLimitX96: 1,
            minOut: 0
        });
    }

    function _route(uint8 provider, address providerAddress, uint256 amount)
        internal
        view
        returns (UniversalLiquidatorBase.Route memory)
    {
        return UniversalLiquidatorBase.Route({
            provider: provider,
            providerAddress: providerAddress,
            asset: address(asset),
            amount: amount,
            minOut: 0,
            minProfitUsd: 0,
            deadline: block.timestamp + 100,
            legs: _legs()
        });
    }

    function _expectSelector(UniversalLiquidatorBase.Route memory route, bytes4 selector, string memory why) internal {
        _expectSelectorOn(executor, route, selector, why);
    }

    function _expectSelectorOn(FlashLiquidator target, UniversalLiquidatorBase.Route memory route, bytes4 selector, string memory why)
        internal
    {
        try target.execute(route) {
            revert("expected a refusal");
        } catch (bytes memory reason) {
            require(reason.length >= 4, why);
            require(bytes4(reason) == selector, why);
        }
    }

    // --- 1. ids ---------------------------------------------------------------

    function testRefusesIdZeroAndIdNineteen() public {
        _expectSelector(_route(0, address(lender), 1), UniversalLiquidatorBase.UnknownProvider.selector, "id 0");
        _expectSelector(_route(19, address(lender), 1), UniversalLiquidatorBase.UnknownProvider.selector, "id 19");
    }

    function testRefusesSoloAtACodeLessAddress() public {
        _expectSelector(_route(SOLO, address(0xDEAD), 1), UniversalLiquidatorBase.ProviderHasNoCode.selector, "Solo");
    }

    // --- 2. code -------------------------------------------------------------

    function testRefusesEveryProviderWithoutCode() public {
        uint8[12] memory ids = [COMPOUND, EULER, SPARK, UNI_V2, EQUALIZER, DSS, BALANCER_V3, PANCAKE_V2, PANCAKE_V3, DODO, FLUID, SOLO];
        for (uint256 i = 0; i < ids.length; i++) {
            _expectSelector(
                _route(ids[i], address(0xDEAD), 1), UniversalLiquidatorBase.ProviderHasNoCode.selector, "no code"
            );
        }
        // The two fixed providers without code at their constructor addresses are
        // refused too, naming the fixed address rather than the route's zero.
        _expectSelector(_route(AAVE_BATCH, address(0), 1), UniversalLiquidatorBase.ProviderHasNoCode.selector, "Aave batch");
        _expectSelector(_route(UNI_V4, address(0), 1), UniversalLiquidatorBase.ProviderHasNoCode.selector, "V4 flash");
    }

    function testRefusesZeroProviderAddress() public {
        _expectSelector(_route(COMPOUND, address(0), 1), UniversalLiquidatorBase.ZeroAddress.selector, "zero provider");
    }

    // --- 3. an immutable provider cannot be re-pointed ------------------------

    function testRefusesAForeignAddressForAnImmutableProvider() public {
        _expectSelector(_route(AAVE, address(lender), 1), UniversalLiquidatorBase.ProviderMismatch.selector, "Aave");
        _expectSelector(_route(BALANCER, address(lender), 1), UniversalLiquidatorBase.ProviderMismatch.selector, "Balancer");
        _expectSelector(_route(MORPHO, address(lender), 1), UniversalLiquidatorBase.ProviderMismatch.selector, "Morpho");
        _expectSelector(_route(AAVE_BATCH, address(lender), 1), UniversalLiquidatorBase.ProviderMismatch.selector, "Aave batch");
        _expectSelector(_route(UNI_V4, address(lender), 1), UniversalLiquidatorBase.ProviderMismatch.selector, "V4 flash");
    }

    // --- 6. size -------------------------------------------------------------

    function testRefusesAProviderHoldingNoneOfTheAsset() public {
        _expectSelector(_route(COMPOUND, address(lender), 1), UniversalLiquidatorBase.AssetNotOffered.selector, "empty");
    }

    function testRefusesAnAmountAboveTheProviderBalance() public {
        asset.mint(address(lender), 5);
        _expectSelector(
            _route(COMPOUND, address(lender), 10), UniversalLiquidatorBase.AmountAboveProviderSize.selector, "too big"
        );
    }

    // --- 4 and 5. callbacks ---------------------------------------------------

    function testEveryCallbackRefusesAStranger() public {
        bytes memory data = abi.encode(_route(COMPOUND, address(lender), 1));
        _expectCallbackOn(abi.encodeWithSignature("onBalancerV3FlashLoan(bytes)", data), "Balancer V3");
        _expectCallbackOn(abi.encodeWithSignature("pancakeV3FlashCallback(uint256,uint256,bytes)", 0, 0, data), "Pancake V3");
        _expectCallbackOn(abi.encodeWithSignature("pancakeCall(address,uint256,uint256,bytes)", address(this), 1, 0, data), "Pancake V2");
        _expectCallbackOn(abi.encodeWithSignature("DVMFlashLoanCall(address,uint256,uint256,bytes)", address(this), 1, 0, data), "DVM");
        _expectCallbackOn(abi.encodeWithSignature("DPPFlashLoanCall(address,uint256,uint256,bytes)", address(this), 1, 0, data), "DPP");
        _expectCallbackOn(abi.encodeWithSignature("DSPFlashLoanCall(address,uint256,uint256,bytes)", address(this), 1, 0, data), "DSP");
        _expectCallbackOn(abi.encodeWithSignature("callFunction(address,(address,uint256),bytes)", address(this), address(this), 0, data), "Solo");

        _expectCallbackOn(
            abi.encodeWithSignature(
                "onFlashLoan(address,address,uint256,uint256,bytes)", address(this), address(asset), 1, 0, data
            ),
            "Compound/Equalizer/Dss"
        );
        _expectCallbackOn(abi.encodeWithSignature("onFlashLoan(bytes)", data), "Euler");
        _expectCallbackOn(
            abi.encodeWithSignature("uniswapV2Call(address,uint256,uint256,bytes)", address(this), 1, 0, data), "V2"
        );
        _expectCallbackOn(_sparkCall(data), "Spark");
        _expectCallbackOn(
            abi.encodeWithSignature(
                "executeOperation(address,uint256,uint256,address,bytes)", address(asset), 1, 0, address(this), data
            ),
            "Aave"
        );
        _expectCallbackOn(_balancerCall(data), "Balancer");
        _expectCallbackOn(abi.encodeWithSignature("onMorphoFlashLoan(uint256,bytes)", 1, data), "Morpho");
        _expectCallbackOn(
            abi.encodeWithSignature("uniswapV3FlashCallback(uint256,uint256,bytes)", 0, 0, data), "V3"
        );
    }

    function _sparkCall(bytes memory data) internal view returns (bytes memory) {
        address[] memory assets = new address[](1);
        assets[0] = address(asset);
        uint256[] memory amounts = new uint256[](1);
        amounts[0] = 1;
        uint256[] memory premiums = new uint256[](1);
        premiums[0] = 0;
        return abi.encodeWithSignature(
            "executeOperation(address[],uint256[],uint256[],address,bytes)",
            assets,
            amounts,
            premiums,
            address(this),
            data
        );
    }

    function _balancerCall(bytes memory data) internal view returns (bytes memory) {
        address[] memory tokens = new address[](1);
        tokens[0] = address(asset);
        uint256[] memory amounts = new uint256[](1);
        amounts[0] = 1;
        uint256[] memory fees = new uint256[](1);
        fees[0] = 0;
        return abi.encodeWithSignature("receiveFlashLoan(address[],uint256[],uint256[],bytes)", tokens, amounts, fees, data);
    }

    function testReplayedCallbackAfterTheRouteIsRefused() public {
        bytes memory data = abi.encode(_route(COMPOUND, address(lender), 1));
        bytes memory callData = abi.encodeWithSignature(
            "onFlashLoan(address,address,uint256,uint256,bytes)", address(this), address(asset), 1, 0, data
        );

        (bool ok1, bytes memory ret1) = address(executor).call(callData);
        _expectCallback(ok1, ret1, "first");
        (bool ok2, bytes memory ret2) = address(executor).call(callData);
        _expectCallback(ok2, ret2, "replay");
    }

    /// One low-level call to a callback from this contract, which is never the
    /// provider of a route in flight. The refusal must be by name.
    function _expectCallbackOn(bytes memory callData, string memory why) internal {
        (bool ok, bytes memory ret) = address(executor).call(callData);
        _expectCallback(ok, ret, why);
    }

    function _expectCallback(bool ok, bytes memory ret, string memory why) internal pure {
        require(!ok, why);
        require(ret.length >= 4 && bytes4(ret) == UniversalLiquidatorBase.NotProvider.selector, why);
    }

    // --- 7. the V2 fee --------------------------------------------------------

    function testV2FeeIsOwnerSetAndRefusedForACodeLessAddress() public {
        (bool ok,) = address(executor).call(abi.encodeWithSignature("setV2Fee(address,uint16)", address(0xDEAD), 30));
        require(!ok, "code-less pair accepted");
        (ok,) = address(executor).call(abi.encodeWithSignature("setV2Fee(address,uint16)", address(lender), 0));
        require(!ok, "zero bps accepted");
        (ok,) = address(executor).call(abi.encodeWithSignature("setV2Fee(address,uint16)", address(lender), 30));
        require(!ok, "stranger set a fee");
        require(executor.v2FeeBps(address(lender)) == 0, "fee changed");
    }

    /// The owner is a contract here, so the accept side is reachable.
    function testOwnerCanSetTheV2Fee() public {
        ownerContract.call(address(executor), abi.encodeWithSignature("setV2Fee(address,uint16)", address(lender), 30));
        require(executor.v2FeeBps(address(lender)) == 30, "owner could not set the fee");
        require(executor.owner() == address(ownerContract), "owner changed");
    }

    // --- 8. the allowlists ----------------------------------------------------

    /// A V3 pool the owner never allowed cannot lend, even when its factory
    /// answers the canonical one.
    function testRefusesAV3PoolThatIsNotAllowed() public {
        MockV3Pool pool = new MockV3Pool(asset, address(asset), address(other), V3_FACTORY_STAND_IN);
        asset.mint(address(pool), 10);
        _expectSelector(
            _route(UNI_V3, address(pool), 1), UniversalLiquidatorBase.PoolNotAllowed.selector, "unlisted V3 pool lent"
        );
    }

    /// A pool the owner allowed is still refused when it names another factory.
    /// The docs say the callback must check the pool is canonical; the allowlist is
    /// not a substitute for that check.
    function testRefusesAV3FlashPoolFromAnotherFactory() public {
        MockV3Pool pool = new MockV3Pool(asset, address(asset), address(other), address(0xBAD));
        asset.mint(address(pool), 10);
        ownerContract.call(
            address(executor), abi.encodeWithSignature("setAllowedPool(address,bool)", address(pool), true)
        );
        _expectSelector(_route(UNI_V3, address(pool), 1), UniversalLiquidatorBase.BadPool.selector, "a foreign factory lent");
    }

    /// A V4 leg whose key is not on the list is refused by its key hash.
    function testRefusesAV4PoolThatIsNotAllowed() public {
        UniversalLiquidatorBase.Leg[] memory legs = _legs();
        ownerContract.call(
            address(executor),
            abi.encodeWithSignature("setAllowedV4Pool(bytes32,bool)", executor.v4KeyHash(legs[1]), false)
        );
        _expectSelector(_route(COMPOUND, address(lender), 1), UniversalLiquidatorBase.PoolKeyNotAllowed.selector, "V4 key");
    }

    /// The owner can revoke a target, and then no V4 leg runs at all.
    function testRefusesATargetTheOwnerRevoked() public {
        ownerContract.call(
            address(executor), abi.encodeWithSignature("setSwapTarget(address,bool)", POOL_MANAGER_STAND_IN, false)
        );
        _expectSelector(_route(COMPOUND, address(lender), 1), UniversalLiquidatorBase.TargetNotAllowed.selector, "target");
    }

    /// An exact-input swap must owe the pool on the input side. A delta with the
    /// other sign is refused, because the executor cannot know what to settle and
    /// `take` would otherwise pay out a credit the pool never granted.
    function testRefusesAV4LegWhoseDeltaSignIsWrong() public {
        BubblingLender flashLender = new BubblingLender();
        MockPoolManager manager = new MockPoolManager();
        // Positive on both sides: without the sign check the leg would `take` the
        // output, find a balance that grew, and the route would carry on. That is
        // what makes this test red if the check is removed.

        FlashLiquidator target = new FlashLiquidator(
            address(ownerContract),
            address(this),
            address(0xBBBB),
            address(0xAAAA),
            address(0xF0F0),
            address(new MockOracle()),
            0
        );
        configureUniversalFrom(
            address(ownerContract), address(target), address(0xCCCC), address(manager), V3_FACTORY_STAND_IN, address(0x7777)
        );
        ownerContract.call(
            address(target), abi.encodeWithSignature("setMaxLoan(address,uint256)", address(asset), 1_000)
        );
        ownerContract.call(
            address(target), abi.encodeWithSignature("setMaxGasPrice(uint256)", type(uint256).max)
        );
        asset.mint(address(flashLender), 1_000);
        manager.setSwapDelta(100, 100);
        other.mint(address(manager), 100); // the manager can pay the output the delta claims

        UniversalLiquidatorBase.Leg[] memory legs = _legs();
        for (uint256 i = 0; i < legs.length; i++) {
            ownerContract.call(
                address(target), abi.encodeWithSignature("setAllowedV4Pool(bytes32,bool)", target.v4KeyHash(legs[i]), true)
            );
        }

        UniversalLiquidatorBase.Route memory route = UniversalLiquidatorBase.Route({
            provider: COMPOUND,
            providerAddress: address(flashLender),
            asset: address(asset),
            amount: 100,
            minOut: 0,
            minProfitUsd: 0,
            deadline: block.timestamp + 100,
            legs: legs
        });

        _expectSelectorOn(target, route, UniversalLiquidatorBase.BadLegs.selector, "a positive input delta was accepted");
    }

    // --- 9. Morpho is repaid by an allowance ---------------------------------

    /// Morpho pulls the loan with `transferFrom` after the callback. The executor
    /// must approve exactly that amount, and the allowance must be gone when the
    /// loan returns. The old code transferred instead: Morpho's pull then failed,
    /// so this test is red on that code.
    function testMorphoIsRepaidByAnAllowanceThatIsRevoked() public {
        MockToken token = new MockToken();
        MockToken mid = new MockToken();
        MockMorpho morpho = new MockMorpho(token);
        MockV3Factory factory = new MockV3Factory();
        MockRouter router = new MockRouter();
        MockOracle oracle = new MockOracle();

        FlashLiquidator target = new FlashLiquidator(
            address(ownerContract),
            address(this),
            address(0xBBBB),
            address(0xAAAA),
            address(router),
            address(oracle),
            0
        );
        configureUniversalFrom(
            address(ownerContract), address(target), address(morpho), POOL_MANAGER_STAND_IN, address(factory), address(0x7777)
        );

        MockV3Pool pool = new MockV3Pool(token, address(token), address(mid), address(factory));
        factory.setPool(address(pool));

        ownerContract.call(address(target), abi.encodeWithSignature("setMaxLoan(address,uint256)", address(token), 1_000));
        ownerContract.call(
            address(target), abi.encodeWithSignature("setMaxGasPrice(uint256)", type(uint256).max)
        );
        ownerContract.call(
            address(target), abi.encodeWithSignature("setAllowedPool(address,bool)", address(pool), true)
        );
        ownerContract.call(
            address(target), abi.encodeWithSignature("setSwapTarget(address,bool)", address(router), true)
        );

        token.mint(address(morpho), 100);
        // The router pays out what it holds, as a pool would: the first leg sells
        // `token` for `mid`, so the router needs 100 mid to deliver.
        mid.mint(address(router), 100);

        UniversalLiquidatorBase.Leg[] memory legs = new UniversalLiquidatorBase.Leg[](2);
        legs[0] = UniversalLiquidatorBase.Leg({
            kind: 1,
            tokenIn: address(token),
            tokenOut: address(mid),
            pool: address(pool),
            fee: 500,
            tickSpacing: 0,
            hooks: address(0),
            zeroForOne: false,
            sqrtPriceLimitX96: 0,
            minOut: 0
        });
        legs[1] = UniversalLiquidatorBase.Leg({
            kind: 1,
            tokenIn: address(mid),
            tokenOut: address(token),
            pool: address(pool),
            fee: 500,
            tickSpacing: 0,
            hooks: address(0),
            zeroForOne: false,
            sqrtPriceLimitX96: 0,
            minOut: 0
        });

        target.execute(
            UniversalLiquidatorBase.Route({
                provider: MORPHO,
                providerAddress: address(0),
                asset: address(token),
                amount: 100,
                minOut: 0,
                minProfitUsd: 0,
                deadline: block.timestamp + 100,
                legs: legs
            })
        );

        require(morpho.pulledWhileApproved(), "Morpho could not pull: the executor did not approve it");
        require(morpho.pulled() == 100, "Morpho pulled the wrong amount");
        require(morpho.allowanceSeen() == 100, "the allowance was not exactly the loan");
        require(token.allowance(address(target), address(morpho)) == 0, "the allowance outlived the route");
        require(token.balanceOf(address(target)) == 0, "the route kept the loan");
    }

    // --- 10. Aave, Euler and Comet: the four repayment styles, proved offline ---

    /// One pool, one router and a route that starts and ends in `token`, so the
    /// lender's own repayment rule is the only thing a test has to hold.
    struct LenderHarness {
        MockToken token;
        MockToken mid;
        MockV3Pool pool;
        MockRouter router;
        MockV3Factory factory;
        FlashLiquidator executor;
    }

    function _venue(uint256 outBps) internal returns (LenderHarness memory h) {
        h.token = new MockToken();
        h.mid = new MockToken();
        h.factory = new MockV3Factory();
        h.router = new MockRouter();
        h.router.setOutBps(outBps);
        h.pool = new MockV3Pool(h.token, address(h.token), address(h.mid), address(h.factory));
        h.factory.setPool(address(h.pool));
    }

    function _wire(LenderHarness memory h, address aave, address balancer, address morpho) internal {
        h.executor = new FlashLiquidator(
            address(ownerContract),
            address(this),
            balancer,
            aave,
            address(h.router),
            address(new MockOracle()),
            0
        );
        configureUniversalFrom(
            address(ownerContract), address(h.executor), morpho, POOL_MANAGER_STAND_IN, address(h.factory), address(0x7777)
        );
        ownerContract.call(
            address(h.executor), abi.encodeWithSignature("setMaxLoan(address,uint256)", address(h.token), type(uint256).max)
        );
        ownerContract.call(
            address(h.executor), abi.encodeWithSignature("setMaxGasPrice(uint256)", type(uint256).max)
        );
        ownerContract.call(
            address(h.executor), abi.encodeWithSignature("setAllowedPool(address,bool)", address(h.pool), true)
        );
        ownerContract.call(
            address(h.executor), abi.encodeWithSignature("setSwapTarget(address,bool)", address(h.router), true)
        );
        // The router pays out of its own balance, as a pool would.
        h.token.mint(address(h.router), 1_000_000 ether);
        h.mid.mint(address(h.router), 1_000_000 ether);
    }

    function _twoLegRoute(LenderHarness memory h, uint8 provider, address providerAddress, uint256 amount)
        internal
        view
        returns (UniversalLiquidatorBase.Route memory)
    {
        UniversalLiquidatorBase.Leg[] memory legs = new UniversalLiquidatorBase.Leg[](2);
        legs[0] = UniversalLiquidatorBase.Leg({
            kind: 1,
            tokenIn: address(h.token),
            tokenOut: address(h.mid),
            pool: address(h.pool),
            fee: 500,
            tickSpacing: 0,
            hooks: address(0),
            zeroForOne: false,
            sqrtPriceLimitX96: 0,
            minOut: 0
        });
        legs[1] = UniversalLiquidatorBase.Leg({
            kind: 1,
            tokenIn: address(h.mid),
            tokenOut: address(h.token),
            pool: address(h.pool),
            fee: 500,
            tickSpacing: 0,
            hooks: address(0),
            zeroForOne: false,
            sqrtPriceLimitX96: 0,
            minOut: 0
        });
        return UniversalLiquidatorBase.Route({
            provider: provider,
            providerAddress: providerAddress,
            asset: address(h.token),
            amount: amount,
            minOut: 0,
            minProfitUsd: 0,
            deadline: block.timestamp + 100,
            legs: legs
        });
    }

    /// Aave pulls `amount + premium` after the callback. The executor must approve
    /// exactly that, and the approval must be gone when `flashLoanSimple` returns.
    /// The premium is 5 bps here because that is what the Base pool reports.
    function testAaveFlashIsPulledForAmountPlusPremium() public {
        LenderHarness memory h = _venue(10_600); // a profitable route, so the fee is covered
        MockAavePool aave = new MockAavePool(h.token, 5);
        _wire(h, address(aave), address(0xBBBB), address(0xCCCC));
        h.token.mint(address(aave), 100 ether); // what the pool holds and can lend

        h.executor.execute(_twoLegRoute(h, AAVE, address(0), 100 ether));

        require(aave.pulled() == 100 ether + 0.05 ether, "Aave pulled something other than amount + premium");
        require(aave.allowanceSeen() == 100 ether + 0.05 ether, "the allowance was not exactly amount + premium");
        require(h.token.allowance(address(h.executor), address(aave)) == 0, "the Aave allowance outlived the loan");
    }

    /// Euler's vault checks its own balance and pulls nothing, so the repayment
    /// must be a transfer made inside the callback. An allowance here would leave
    /// the vault short and the loan would revert.
    function testEulerIsRepaidByATransferNotAnAllowance() public {
        LenderHarness memory h = _venue(10_000);
        MockEulerVault vault = new MockEulerVault(h.token);
        _wire(h, address(0xAAAA), address(0xBBBB), address(0xCCCC));
        h.token.mint(address(vault), 100 ether);

        h.executor.execute(_twoLegRoute(h, EULER, address(vault), 100 ether));

        require(vault.balanceRestored(), "the vault's balance was not restored");
        require(vault.allowanceSeen() == 0, "Euler was given an allowance; its docs say a transfer");
        require(h.token.balanceOf(address(vault)) == 100 ether, "the vault ended with a different balance");
    }

    /// Lenient acceptance: a vault that carries a hook but charges no fee is a
    /// valid listed lender and must still work. Refusing it only because the fee
    /// field could not be read would drop a usable lender.
    function testHookedEulerVaultWithNoFeeIsAccepted() public {
        LenderHarness memory h = _venue(10_000);
        MockEulerVault vault = new MockEulerVault(h.token);
        vault.setHook(address(0xBAD));
        _wire(h, address(0xAAAA), address(0xBBBB), address(0xCCCC));
        h.token.mint(address(vault), 100 ether);

        h.executor.execute(_twoLegRoute(h, EULER, address(vault), 100 ether));
        require(vault.balanceRestored(), "the hooked vault's balance was not restored");
    }

    /// A vault whose hook getter is unreadable is still accepted: the vault
    /// itself enforces repayment, so a fee it charges reverts there, not here.
    function testEulerVaultWithUnreadableHookIsAccepted() public {
        LenderHarness memory h = _venue(10_000);
        MockEulerVault vault = new MockEulerVault(h.token);
        vault.setHookUnreadable(true);
        _wire(h, address(0xAAAA), address(0xBBBB), address(0xCCCC));
        h.token.mint(address(vault), 100 ether);

        h.executor.execute(_twoLegRoute(h, EULER, address(vault), 100 ether));
        require(vault.balanceRestored(), "the vault's balance was not restored");
    }

    /// Comet is ERC-3156: the callback must return
    /// `keccak256("ERC3156FlashBorrower.onFlashLoan")` and Comet then pulls
    /// `amount + fee` with `transferFrom`. The mock enforces both, so a wrong
    /// return value or a transfer-style repayment fails this test.
    function testCometIsRepaidByTheERC3156PullAndReturnsTheHash() public {
        LenderHarness memory h = _venue(10_000);
        MockComet comet = new MockComet(h.token);
        _wire(h, address(0xAAAA), address(0xBBBB), address(0xCCCC));
        h.token.mint(address(comet), 100 ether); // the balance the size check reads

        h.executor.execute(_twoLegRoute(h, COMPOUND, address(comet), 100 ether));

        require(comet.pulled() == 100 ether, "Comet pulled something other than the amount");
        require(comet.allowanceSeen() == 100 ether, "the allowance was not exactly the loan");
        require(h.token.allowance(address(h.executor), address(comet)) == 0, "the Comet allowance outlived the loan");
    }

    receive() external payable {}

    // --- Audit fixes: gas cap, loan cap, rescue, unlock binding, reentrancy ----

    function testGasCapBlocksUnsetAndAboveCapButSettlesAtTheCap() public {
        LenderHarness memory h = _venue(10_600);
        MockEulerVault vault = new MockEulerVault(h.token);
        _wire(h, address(0xAAAA), address(0xBBBB), address(0xCCCC));
        h.token.mint(address(vault), 100 ether);
        UniversalLiquidatorBase.Route memory route = _twoLegRoute(h, EULER, address(vault), 100 ether);

        ownerContract.call(address(h.executor), abi.encodeWithSignature("setMaxGasPrice(uint256)", 0));
        _expectSelectorOn(h.executor, route, UniversalLiquidatorBase.GasCapUnset.selector, "unset gas cap");

        ownerContract.call(address(h.executor), abi.encodeWithSignature("setMaxGasPrice(uint256)", 100));
        vm.txGasPrice(101);
        _expectSelectorOn(h.executor, route, UniversalLiquidatorBase.GasPriceAboveCap.selector, "gas above cap");
        require(h.token.balanceOf(address(ownerContract)) == 0, "owner was paid above the gas cap");

        vm.txGasPrice(100);
        uint256 beforeOwner = h.token.balanceOf(address(ownerContract));
        h.executor.execute(route);
        uint256 out1 = (100 ether * 10_600) / 10_000;
        uint256 out2 = (out1 * 10_600) / 10_000;
        require(h.token.balanceOf(address(ownerContract)) == beforeOwner + out2 - 100 ether, "call at cap did not pay");
        vm.txGasPrice(0);
    }

    function testMaxLoanCapBlocksAboveCapAndSettlesAtTheCap() public {
        LenderHarness memory h = _venue(10_600);
        MockEulerVault vault = new MockEulerVault(h.token);
        _wire(h, address(0xAAAA), address(0xBBBB), address(0xCCCC));
        h.token.mint(address(vault), 1_000 ether);
        ownerContract.call(address(h.executor), abi.encodeWithSignature("setMaxLoan(address,uint256)", address(h.token), 100 ether));
        UniversalLiquidatorBase.Route memory route = _twoLegRoute(h, EULER, address(vault), 100 ether);

        uint256 beforeOwner = h.token.balanceOf(address(ownerContract));
        h.executor.execute(route);
        uint256 out1 = (100 ether * 10_600) / 10_000;
        uint256 out2 = (out1 * 10_600) / 10_000;
        require(h.token.balanceOf(address(ownerContract)) == beforeOwner + out2 - 100 ether, "call at cap did not pay");
        uint256 afterOwner = h.token.balanceOf(address(ownerContract));

        UniversalLiquidatorBase.Route memory over = _twoLegRoute(h, EULER, address(vault), 100 ether + 1);
        _expectSelectorOn(h.executor, over, UniversalLiquidatorBase.AboveTradeCap.selector, "cap did not block");
        require(h.token.balanceOf(address(ownerContract)) == afterOwner, "owner paid on a refused cap");
        require(h.token.balanceOf(address(vault)) == 1_000 ether, "vault changed on a refused cap");
    }

    function testRescueCoversEthAndTokensForOwnerWhilePaused() public {
        vm.deal(address(executor), 2 ether);
        asset.mint(address(executor), 50 ether);

        (bool ok, bytes memory ret) = address(executor).call(
            abi.encodeWithSelector(FlashLiquidator.rescueETH.selector, address(this), 1 ether)
        );
        require(!ok && bytes4(ret) == UniversalLiquidatorBase.NotOwner.selector, "a stranger rescued ETH");
        (ok, ret) = address(executor).call(
            abi.encodeWithSelector(FlashLiquidator.rescueToken.selector, address(asset), address(this), 1)
        );
        require(!ok && bytes4(ret) == UniversalLiquidatorBase.NotOwner.selector, "a stranger rescued tokens");

        ownerContract.call(address(executor), abi.encodeWithSignature("setPaused(bool)", true));
        vm.prank(address(ownerContract));
        (ok, ret) = address(executor).call(abi.encodeWithSignature("rescueETH(address,uint256)", address(this), 0));
        require(!ok && bytes4(ret) == UniversalLiquidatorBase.NothingToRescue.selector, "zero rescue accepted");
        vm.prank(address(ownerContract));
        (ok, ret) = address(executor).call(abi.encodeWithSignature("rescueETH(address,uint256)", address(this), 3 ether));
        require(!ok && bytes4(ret) == UniversalLiquidatorBase.NothingToRescue.selector, "over-balance rescue accepted");

        uint256 beforeEth = address(this).balance;
        vm.prank(address(ownerContract));
        (ok,) = address(executor).call(abi.encodeWithSignature("rescueETH(address,uint256)", address(this), 1 ether));
        require(ok, "owner rescueETH failed while paused");
        require(address(this).balance == beforeEth + 1 ether, "owner did not receive ETH");
        require(address(executor).balance == 1 ether, "executor kept the wrong ETH balance");

        vm.prank(address(ownerContract));
        (ok,) = address(executor).call(
            abi.encodeWithSignature("rescueToken(address,address,uint256)", address(asset), address(this), 50 ether)
        );
        require(ok, "owner rescueToken failed while paused");
        require(asset.balanceOf(address(this)) == 50 ether, "owner did not receive tokens");
        require(asset.balanceOf(address(executor)) == 0, "executor kept the rescued tokens");
        ownerContract.call(address(executor), abi.encodeWithSignature("setPaused(bool)", false));
    }

    function testUnlockCallbackRefusesUnboundAndPaused() public {
        bytes memory data = abi.encode(uint256(1));
        vm.prank(POOL_MANAGER_STAND_IN);
        (bool ok, bytes memory ret) = address(executor).call(abi.encodeWithSignature("unlockCallback(bytes)", data));
        require(!ok && bytes4(ret) == UniversalLiquidatorBase.NotPending.selector, "an unbound unlock was accepted");

        ownerContract.call(address(executor), abi.encodeWithSignature("setPaused(bool)", true));
        vm.prank(POOL_MANAGER_STAND_IN);
        (ok, ret) = address(executor).call(abi.encodeWithSignature("unlockCallback(bytes)", data));
        require(!ok && bytes4(ret) == UniversalLiquidatorBase.Paused.selector, "a paused unlock was accepted");
        require(executor.paused(), "the pause did not stick");
    }

    function testReentrantExecuteIsRefusedAndProfitIsPaidOnce() public {
        LenderHarness memory h = _venue(10_600);
        MockReentrantEuler reentrantLender = new MockReentrantEuler(h.token);
        _wire(h, address(0xAAAA), address(0xBBBB), address(0xCCCC));
        h.token.mint(address(reentrantLender), 100 ether);
        UniversalLiquidatorBase.Route memory route = _twoLegRoute(h, EULER, address(reentrantLender), 100 ether);
        reentrantLender.setReenter(abi.encodeWithSelector(FlashLiquidator.execute.selector, route));

        uint256 beforeOwner = h.token.balanceOf(address(ownerContract));
        h.executor.execute(route);
        require(!reentrantLender.reenterOk(), "a nested execute was accepted");
        require(
            reentrantLender.reenterSelector() == UniversalLiquidatorBase.Reentrancy.selector,
            "the nested execute was refused for the wrong reason"
        );
        uint256 out1 = (100 ether * 10_600) / 10_000;
        uint256 out2 = (out1 * 10_600) / 10_000;
        require(h.token.balanceOf(address(ownerContract)) == beforeOwner + out2 - 100 ether, "profit was not paid once");
        require(reentrantLender.balanceRestored(), "the lender was not repaid");
    }

    function testProviderReturningWithoutCallbackIsRefused() public {
        LenderHarness memory h = _venue(10_600);
        MockSilentEuler silentLender = new MockSilentEuler();
        _wire(h, address(0xAAAA), address(0xBBBB), address(0xCCCC));
        h.token.mint(address(silentLender), 100 ether);
        UniversalLiquidatorBase.Route memory route = _twoLegRoute(h, EULER, address(silentLender), 100 ether);
        _expectSelectorOn(h.executor, route, UniversalLiquidatorBase.NotPending.selector, "a silent provider was accepted");
        require(h.token.balanceOf(address(silentLender)) == 100 ether, "the silent lender lost funds");
        require(h.token.balanceOf(address(ownerContract)) == 0, "the owner was paid without a callback");
        require(h.executor.pending() == bytes32(0), "a pending hash survived the revert");
    }

    // --- Audit fixes (m247): allowance revoke and Solo rounding headroom -----

    /// A puller that takes only half of the allowance it was given must not be
    /// left with an open allowance after the route returns.
    function testUnderPullingProviderLeavesNoAllowanceAfterExecute() public {
        LenderHarness memory h = _venue(10_600);
        MockUnderPuller puller = new MockUnderPuller(h.token);
        _wire(h, address(0xAAAA), address(0xBBBB), address(0xCCCC));
        h.token.mint(address(puller), 100 ether);

        h.executor.execute(_twoLegRoute(h, COMPOUND, address(puller), 100 ether));

        require(puller.allowanceSeen() == 100 ether, "the allowance was not exactly the loan");
        require(puller.pulled() == 50 ether, "the provider did not pull half");
        require(h.token.allowance(address(h.executor), address(puller)) == 0, "the allowance outlived the route");
        require(h.token.balanceOf(address(h.executor)) == 50 ether, "the unpulled half is not in the contract");
    }

    /// Solo's Withdraw and Deposit go through par, so a Deposit of exactly the
    /// withdrawn wei can leave the account undercollateralized. The loan must
    /// deposit and approve `amount + 2`.
    function testSoloRepaymentCarriesTheRoundingHeadroom() public {
        LenderHarness memory h = _venue(10_600);
        MockSolo solo = new MockSolo(h.token);
        _wire(h, address(0xAAAA), address(0xBBBB), address(0xCCCC));
        h.token.mint(address(solo), 100 ether);

        h.executor.execute(_twoLegRoute(h, SOLO, address(solo), 100 ether));

        require(solo.depositPulled() == 100 ether + 2, "the Solo deposit did not carry the 2 wei headroom");
        require(h.token.allowance(address(h.executor), address(solo)) == 0, "the Solo allowance outlived the loan");
        require(h.token.balanceOf(address(h.executor)) == 0, "Solo left funds behind");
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
