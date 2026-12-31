// SPDX-License-Identifier: MIT
// PURPOSE: Solidity source Universal Executor.t for aave-keeper-base.
pragma solidity ^0.8.24;

import {UniversalExecutor, IAavePoolU} from "../UniversalExecutor.sol";

contract UEToken {
    string public symbol;
    uint8 public decimals = 18;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    constructor(string memory symbol_) {
        symbol = symbol_;
    }

    function mint(address to, uint256 amount) external {
        balanceOf[to] += amount;
    }

    function approve(address spender, uint256 amount) external returns (bool) {
        allowance[msg.sender][spender] = amount;
        return true;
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
        require(balanceOf[from] >= amount, "balance");
        balanceOf[from] -= amount;
        balanceOf[to] += amount;
        return true;
    }
}

contract UEAave {
    UEToken public immutable debt;
    UEToken public immutable collateral;
    uint256 public premium;
    uint256 public collateralOut;

    constructor(UEToken debt_, UEToken collateral_) {
        debt = debt_;
        collateral = collateral_;
    }

    function setPremium(uint256 value) external {
        premium = value;
    }

    function setCollateralOut(uint256 value) external {
        collateralOut = value;
    }

    function getReserveData(address) external view returns (IAavePoolU.ReserveData memory r) {
        r.aTokenAddress = address(this);
    }

    function flashLoanSimple(address receiver, address asset, uint256 amount, bytes calldata params, uint16)
        external
    {
        require(asset == address(debt), "asset");
        debt.transfer(receiver, amount);
        require(UniversalExecutor(receiver).executeOperation(asset, amount, premium, receiver, params), "callback");
        debt.transferFrom(receiver, address(this), amount + premium);
    }

    function liquidationCall(address collateralAsset, address debtAsset, address, uint256 debtToCover, bool)
        external
    {
        require(collateralAsset == address(collateral) && debtAsset == address(debt), "assets");
        debt.transferFrom(msg.sender, address(this), debtToCover);
        uint256 out = (debtToCover * collateralOut) / 1e18;
        collateral.transfer(msg.sender, out);
    }
}

contract UERouter {
    struct ExactInputParams {
        bytes path;
        address recipient;
        uint256 amountIn;
        uint256 amountOutMinimum;
    }

    mapping(address => address) public outOf;
    mapping(address => uint256) public rate;

    function setHop(address tokenIn, address tokenOut, uint256 rate_) external {
        outOf[tokenIn] = tokenOut;
        rate[tokenIn] = rate_;
    }

    function multicall(uint256, bytes[] calldata data) external returns (bytes[] memory results) {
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
        address tokenIn = address(bytes20(p.path));
        address tokenOut = outOf[tokenIn];
        require(tokenOut != address(0), "hop");
        UEToken(tokenIn).transferFrom(msg.sender, address(this), p.amountIn);
        amountOut = (p.amountIn * rate[tokenIn]) / 1e18;
        UEToken(tokenOut).transfer(p.recipient, amountOut);
    }
}

contract UEOracle {
    mapping(address => uint256) public price;
    function setPrice(address asset, uint256 p) external {
        price[asset] = p;
    }
    function getAssetPrice(address asset) external view returns (uint256) {
        return price[asset];
    }
}

contract UniversalExecutorTest {
    address constant OWNER = address(0xA11CE);
    address constant OPERATOR = address(0xB0B);
    address constant USER = address(0xCAFE);

    UEToken debt;
    UEToken coll;
    UEAave aave;
    UERouter router;
    UniversalExecutor ex;

    function _setup() internal {
        debt = new UEToken("DEBT");
        coll = new UEToken("COLL");
        aave = new UEAave(debt, coll);
        router = new UERouter();
        UEOracle oracle = new UEOracle();
        oracle.setPrice(address(debt), 1e8);
        ex = new UniversalExecutor(address(this), OPERATOR, address(aave), address(router), address(oracle), 0);
        debt.mint(address(aave), 1_000e18);
        coll.mint(address(aave), 1_000e18);
        debt.mint(address(router), 1_000e18);
        router.setHop(address(coll), address(debt), 9e17);
        aave.setCollateralOut(2e18);
        ex.setLender(1, address(aave), 5);
        ex.setAllowedCall(address(aave), UEAave.liquidationCall.selector, true);
        ex.setMaxLoan(address(debt), 1_000e18);
    }

    function _liqPlan() internal view returns (UniversalExecutor.Plan memory p) {
        p.provider = 1;
        p.asset = address(debt);
        p.amount = 100e18;
        p.deadline = block.timestamp + 100;
        p.liq = UniversalExecutor.Liq({
            active: true,
            collateral: address(coll),
            user: USER,
            debtToCover: 100e18,
            receiveAToken: false
        });
        p.legs = new UniversalExecutor.Leg[](1);
        p.legs[0] = UniversalExecutor.Leg({tokenIn: address(coll), tokenOut: address(debt), fee: 500});
    }

    function testLiquidationAndSwapInOneCall() public {
        _setup();
        ex.executePlan(_liqPlan());
        // 100 debt borrowed -> 200 collateral -> 180 debt returned -> repay 100 -> 80 profit.
        // The test contract is the owner, so profit lands here.
        require(debt.balanceOf(address(this)) == 80e18, "owner profit");
    }

    function testRefusesLiquidationWhenSelectorNotAllowed() public {
        _setup();
        ex.setAllowedCall(address(aave), UEAave.liquidationCall.selector, false);
        bool reverted = false;
        try ex.executePlan(_liqPlan()) {
            reverted = false;
        } catch {
            reverted = true;
        }
        require(reverted, "selector not allowed must revert");
    }

    function testAutoChoiceUsesRegistry() public {
        _setup();
        (uint8 best, uint256 fee) = ex.chooseLender(address(debt), 100e18);
        require(best == 1 && fee == 5, "registry choice");
    }
}
