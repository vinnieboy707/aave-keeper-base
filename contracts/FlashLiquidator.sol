// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// Minimal interfaces — no external dependencies, so this compiles standalone.
interface IERC20Like {
    function balanceOf(address account) external view returns (uint256);
    function approve(address spender, uint256 amount) external returns (bool);
    function transfer(address to, uint256 amount) external returns (bool);
}

interface IBalancerVault {
    function flashLoan(
        address recipient,
        address[] calldata tokens,
        uint256[] calldata amounts,
        bytes calldata userData
    ) external;
}

interface IAavePool {
    function liquidationCall(
        address collateralAsset,
        address debtAsset,
        address user,
        uint256 debtToCover,
        bool receiveAToken
    ) external;
}

/// Uniswap V3 SwapRouter02. Note: unlike the original SwapRouter, this struct
/// carries no deadline field.
interface ISwapRouter02 {
    struct ExactInputParams {
        bytes path;
        address recipient;
        uint256 amountIn;
        uint256 amountOutMinimum;
    }

    function exactInput(ExactInputParams calldata params) external payable returns (uint256 amountOut);
}

/**
 * @title FlashLiquidator
 * @notice Liquidates an unhealthy Aave V3 position using a Balancer V2 flash
 *         loan, so the keeper needs no working capital.
 *
 * Flow, all inside one transaction:
 *   1. Borrow exactly `debtToCover` of the debt asset from the Balancer Vault.
 *   2. Approve the Aave Pool and call `liquidationCall`, receiving the
 *      underlying collateral.
 *   3. Swap the seized collateral back into the debt asset on Uniswap V3,
 *      with `amountOutMinimum` set to loan + fee + minProfit. If the market
 *      cannot deliver that, the swap reverts and nothing happens.
 *   4. Repay the Vault, send the remaining profit to the owner.
 *
 * Safety properties:
 *   - `receiveFlashLoan` is callable only by the Balancer Vault.
 *   - `liquidate` is callable only by the owner or its operator (the hot keeper
 *     key). The owner is immutable and receives every profit, so a compromised
 *     operator can waste its own gas but cannot redirect a cent.
 *   - The owner can revoke the operator and pause every liquidation in one
 *     transaction; the pause blocks the owner too.
 *   - The contract holds no funds between transactions; profit is forwarded
 *     in the same call that earns it. `rescueToken` exists only for dust sent
 *     here by mistake.
 *   - Every failure reverts the whole transaction, including the liquidation.
 */
contract FlashLiquidator {
    error NotVault();
    error NotOwner();
    error NotOperator();
    error Paused();
    error ZeroAddress();
    error NotProfitable(uint256 available, uint256 required);
    error ApproveFailed();
    error TransferFailed();

    /// @notice Emitted once per successful liquidation, after the profit is paid.
    /// @dev Every number here is measured inside this transaction, so the keeper
    ///      can reconcile the receipt against what it asked for: what Aave
    ///      actually covered, what was seized, what Balancer charged, what the
    ///      owner was paid.
    event Liquidated(
        address indexed user,
        address indexed debtAsset,
        address indexed collateralAsset,
        uint256 debtCovered,
        uint256 collateralSeized,
        uint256 flashFee,
        uint256 profit
    );

    /// @notice The hot keeper key changed. Zero means only the owner may liquidate.
    event OperatorChanged(address indexed operator);

    /// @notice The circuit breaker changed. True blocks every liquidation.
    event PausedChanged(bool paused);

    /// @notice Tokens stranded in this contract were returned to the owner's chosen address.
    event Rescued(address indexed token, address indexed to, uint256 amount);

    IBalancerVault public immutable vault;
    IAavePool public immutable pool;
    ISwapRouter02 public immutable router;
    /// @notice Cold key: receives every profit and is the only address that can
    ///         change the operator or the pause.
    address public immutable owner;
    /// @notice Hot keeper key. May liquidate; can never move funds to itself.
    address public operator;
    /// @notice Owner-controlled circuit breaker, checked before the flash loan.
    bool public paused;

    struct Params {
        address collateralAsset;
        address debtAsset;
        address user;
        uint256 debtToCover;
        uint256 minProfit;
        bytes swapPath;
    }

    /// @param vault_ Balancer V2 Vault used for the flash loan.
    /// @param pool_ Aave V3 Pool that owns the position.
    /// @param router_ Uniswap V3 SwapRouter02 used for the swap leg.
    /// @param owner_ Cold key that receives every profit and alone may change
    ///        the operator or the pause. It is a constructor argument, not the
    ///        deployer: a funded deploy key can pay gas and own nothing, and a
    ///        cold owner never has to hold a balance on a networked host.
    constructor(address vault_, address pool_, address router_, address owner_) {
        if (vault_ == address(0) || pool_ == address(0) || router_ == address(0) || owner_ == address(0)) {
            revert ZeroAddress();
        }
        vault = IBalancerVault(vault_);
        pool = IAavePool(pool_);
        router = ISwapRouter02(router_);
        owner = owner_;
        operator = owner_;
    }

    /// @notice Entry point. Requests the flash loan; everything else happens in the callback.
    function liquidate(Params calldata p) external {
        if (msg.sender != owner && msg.sender != operator) revert NotOperator();
        if (paused) revert Paused();

        address[] memory tokens = new address[](1);
        tokens[0] = p.debtAsset;
        uint256[] memory amounts = new uint256[](1);
        amounts[0] = p.debtToCover;

        vault.flashLoan(address(this), tokens, amounts, abi.encode(p));
    }

    /// @notice Sets the hot keeper key. Owner-only; zero revokes liquidation rights.
    function setOperator(address operator_) external {
        if (msg.sender != owner) revert NotOwner();
        operator = operator_;
        emit OperatorChanged(operator_);
    }

    /// @notice Owner-only circuit breaker. Paused stops liquidations for everyone.
    function setPaused(bool paused_) external {
        if (msg.sender != owner) revert NotOwner();
        paused = paused_;
        emit PausedChanged(paused_);
    }

    /// @notice Returns tokens stranded in this contract. The contract never holds
    ///         funds between liquidations, so this is for dust sent by mistake.
    function rescueToken(address token, address to, uint256 amount) external {
        if (msg.sender != owner) revert NotOwner();
        if (to == address(0)) revert ZeroAddress();
        _transfer(token, to, amount);
        emit Rescued(token, to, amount);
    }

    /// @notice Balancer Vault callback. Must return `amounts + feeAmounts` to the Vault.
    function receiveFlashLoan(
        address[] calldata,
        uint256[] calldata amounts,
        uint256[] calldata feeAmounts,
        bytes calldata userData
    ) external {
        if (msg.sender != address(vault)) revert NotVault();

        Params memory p = abi.decode(userData, (Params));
        uint256 owed = amounts[0] + feeAmounts[0];
        uint256 required = owed + p.minProfit;

        _approve(p.debtAsset, address(pool), p.debtToCover);

        // Aave caps `debtToCover` at what the close factor allows instead of
        // reverting, so the balance move is measured to report what was really
        // covered rather than what was requested.
        uint256 covered = _liquidateAndMeasure(p.collateralAsset, p.debtAsset, p.user, p.debtToCover);

        uint256 seized = IERC20Like(p.collateralAsset).balanceOf(address(this));
        if (seized > 0) {
            _approve(p.collateralAsset, address(router), seized);
            router.exactInput(
                ISwapRouter02.ExactInputParams({
                    path: p.swapPath,
                    recipient: address(this),
                    amountIn: seized,
                    // The swap itself enforces the economics: it reverts if the
                    // collateral cannot be converted into loan + fee + profit.
                    amountOutMinimum: required
                })
            );
        }

        uint256 balance = IERC20Like(p.debtAsset).balanceOf(address(this));
        if (balance < required) revert NotProfitable(balance, required);

        _transfer(p.debtAsset, address(vault), owed);

        uint256 profit = balance - owed;
        if (profit > 0) _transfer(p.debtAsset, owner, profit);

        _emitLiquidated(p, covered, seized, feeAmounts[0], profit);
    }

    /// @dev Emitting from a helper keeps the callback inside the stack limit:
    ///      the eight-argument log expression on top of its existing locals was
    ///      reported as stack-too-deep without via-ir, and the deploy build must
    ///      use the same compiler settings as the tests.
    function _emitLiquidated(
        Params memory p,
        uint256 covered,
        uint256 seized,
        uint256 flashFee,
        uint256 profit
    ) private {
        emit Liquidated(p.user, p.debtAsset, p.collateralAsset, covered, seized, flashFee, profit);
    }

    /// @dev Kept separate from the callback: two extra locals there cost more
    ///      stack than the callback has (solc reported stack-too-deep).
    function _liquidateAndMeasure(
        address collateralAsset,
        address debtAsset,
        address user,
        uint256 debtToCover
    ) private returns (uint256 covered) {
        uint256 before = IERC20Like(debtAsset).balanceOf(address(this));
        pool.liquidationCall(collateralAsset, debtAsset, user, debtToCover, false);
        uint256 afterBalance = IERC20Like(debtAsset).balanceOf(address(this));
        covered = before > afterBalance ? before - afterBalance : 0;
    }

    function _approve(address token, address spender, uint256 amount) private {
        (bool ok, bytes memory data) =
            token.call(abi.encodeWithSelector(IERC20Like.approve.selector, spender, amount));
        if (!ok || (data.length != 0 && !abi.decode(data, (bool)))) revert ApproveFailed();
    }

    function _transfer(address token, address to, uint256 amount) private {
        (bool ok, bytes memory data) =
            token.call(abi.encodeWithSelector(IERC20Like.transfer.selector, to, amount));
        if (!ok || (data.length != 0 && !abi.decode(data, (bool)))) revert TransferFailed();
    }
}
