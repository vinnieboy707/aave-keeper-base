# /concepts/explore-available-balancer-pools/autorange-pool/reclamm-pool-math.md

## AutoRange Pool Math

### Intro

The AutoRange Pool is based on a "constant product," essentially equivalent to standard weighted math (with a clever redefinition of the token balances). The idea is to concentrate liquidity by adding price bounds to the constant product curve using virtual balances: $L = (R\_a + V\_a)(R\_b + V\_b)$, where $R\_a$ and $R\_b$ are the real balances of the token, and $V\_a$ and $V\_b$ are the virtual balances of the token.

Currently, in fungible concentrated liquidity pools with fixed price intervals, LPs may need to actively migrate liquidity between CL pools to avoid losing fee revenue to pools that have gone out of range. The AutoRange Pool automatically readjusts the price interval, so that a retail LP can confidently deposit assets and rely on the pool to manage them efficiently and profitably.

### Concepts

#### Virtual Balances

Virtual Balances can be understood as offsets to the real token balances, so that the balances of the pool are never lower than the virtual balance. (`balance = real balance + virtual balance`)

Therefore, even if the real balance of a token goes to zero, the virtual balance will keep the token balance (and therefore price) above zero. In practice, it restricts the token price between two bounds, defined by the virtual balances of each token. The image below illustrates a constant product price curve with hard price limits, "soft" margins (described later - basically the threshold where the pool will begin self-adjusting), and the "target" price, usually close to the middle of the range.

![AutoRange price curve illustration](/images/reclamm-initial-state.png)

#### Initial Virtual Balances

During pool creation, the pool creator will define the `minimum price` ($P\_{a\_{min}}$) and the `maximum price` ($P\_{a\_{max}}$). Given these three parameters, we can calculate the initial virtual balances.

The invariant of an AutoRange Pool is calculated as follows:

$L = (R\_a + V\_a)(R\_b + V\_b)$

Where $R\_a$ and $R\_b$ are the real balances, $V\_a$ and $V\_b$ are the virtual balances, and $L$ is the invariant. The current price of the pool is given by:

$P\_a = \frac{R\_b + V\_b}{R\_a + V\_a}$

Note that we have (arbitrarily) defined it as B/A (i.e., prices represent the value of token A denominated in token B. In other words, how many B tokens equal the value of one A token.)

Given the price formula, we know that the minimum price happens when the denominator takes on its maximum value: $R\_a = R\_{a\_{max}}$. In this state, $R\_b = 0$. (At the edges, one of the balances will be maximum, and the other balance will be 0). Before the initialization of the pool the "maximum" balance is not known - so, to calculate the initial balances of the pool, we set the maximum balance of token A to an arbitrary value, and then we can scale accordingly when the initialization amounts are known:

$P\_{a\_{min}} = \frac{V\_b}{R\_{a\_{max}} + V\_a}, P\_{a\_{max}} = \frac{R\_{b\_{max}} + V\_b}{V\_a}$

Since the invariant is constant, we can deduce that the invariant formulas in these two edge points are, respectively:

$L = (R\_{a\_{max}} + V\_a)(V\_b)$

$L = (V\_a)(R\_{b\_{max}} + V\_b)$

One last concept important to calculate the initial virtual balances is the price ratio, defined in the next section. Since $Q\_0^2 = \frac{P\_{a\_{max}}}{P\_{a\_{min}}}$, substituting the max and min price formulas, we have:

$Q\_0^2 = \frac{(R\_{a\_{max}} + V\_a)(R\_{b\_{max}} + V\_b)}{V\_aV\_b}$

Using the two invariant formulas for the edges, we have

$Q\_0^2 = \frac{\frac{L}{V\_b}\frac{L}{Va}}{V\_aV\_b} = \frac{L^2}{V\_a^2V\_b^2}$

Now we have a way to calculate the invariant based on the virtual balances. Since $Q\_0^2 = \frac{P\_{a\_{max}}}{P\_{a\_{min}}}$,

$L = V\_aV\_b\sqrt{\frac{P\_{a\_{max}}}{P\_{a\_{min}}}}$

Now we need a way to use these prices to calculate $V\_a$ and $V\_b$. Since the virtual balances are proportional to the real balances, we will randomly choose a $R\_{a\_{max}} = R\_{a\_{max}}'$, which will allow us to calculate $V\_a'$ and $V\_b'$. When the pool is initialized we can find $V\_a$ and $V\_b$ by multiplying the $V\_a'$ and $V\_b'$ by the rate $\frac{R\_{a\_{max}}}{R\_{a\_{max}}'}$, where $R\_{a\_{max}}$ is calculated based on the initialization balances.

So, using the invariant $L = (R\_{a\_{max}}' + V\_a')(V\_b')$, we have that

$(R\_{a\_{max}}' + V\_a')(V\_b') = V\_a'V\_b'\sqrt{\frac{P\_{a\_{max}}}{P\_{a\_{min}}}}$

$V\_b'$ cancels out, so we can isolate $V\_a'$:

$V\_a' = \frac{R\_{a\_{max}}'}{\sqrt{\frac{P\_{a\_{max}}}{P\_{a\_{min}}}} - 1}$

Using the $P\_{a\_{min}}$ formula, we have:

$V\_b' = (R\_{a\_{max}}' + V\_a')(P\_{a\_{min}})$

#### Initial Real Balances

Now we need to find the balances $R\_a'$ and $R\_b'$ corresponding to the desired `target price` ($P\_{a\_{target}}$), which was also given by the user when the pool was created. These values will be used to inform the initializer of the pool of the correct token proportion required to initialize the pool at the given target price.

To calculate it, let's use $P\_{a\_{target}} = \frac{R\_b' + V\_b'}{R\_a' + V\_a'}$ , $L = (R\_a' + V\_a')(R\_b' + V\_b')$ and $Q\_0 = \frac{L}{V\_a'V\_b'}$.

Using the invariant formula in $P\_{a\_{target}}$, we have that $P\_{a\_{target}} = \frac{(R\_b' + V\_b')^2}{L}$.

Since $L = Q\_0V\_a'V\_b'$, $P\_{a\_{target}} = \frac{(R\_b' + V\_b')^2}{Q\_0V\_a'V\_b'}$, which leads to

$R\_b' = \sqrt{P\_{a\_{target}}Q\_0V\_a'V\_b'} - V\_b'$

Then, isolating $R\_a'$ in the $P\_{a\_{target}}$ formula, we have

$R\_a' = \frac{R\_b' + V\_b' - V\_a'P\_{target}}{P\_{target}}$

#### Balance Ratio

As noted above, the Balance Ratio is the proportion of token B in relation to token A that must be used to initialize the pool, so that the target price is respected.

$balanceRatio = \frac{R\_b'}{R\_a'}$

#### Initialization

Finally, when initializing, we need to scale $V\_a'$ and $V\_b'$ to the initial balances of the pool. The scale is $\frac{R\_a}{R\_a'}$ (which is the same rate as $\frac{R\_{a\_{max}}}{R\_{a\_{max}}'}$). So

$V\_a = \frac{R\_aV\_a'}{R\_a'}, V\_b = \frac{R\_aV\_b'}{R\_a'}$

### Price Ratio ($Q\_0^2$)

The Price Ratio is the ratio between the high and low price bounds of the range. The current price of token A is defined as $P\_A = \frac{R\_b + V\_b}{R\_a + V\_a}$.

The highest price of A ($P\_{max\_A}$) is reached when the real balance of A is 0. So, the price is defined as:

![AutoRange price equation](/images/reclamm-price-equation.png)

The Price Ratio is calculated as $Q\_0^2 = \frac{P\_{max\_A}}{P\_{min\_A}}$.

For example, let's say the pool has virtual balances of 1000 of each token. Also, let's assume that when the real balance of token A is 0, token B is 1000 ($R\_{max\_{B}}$), and vice versa.

In the example, $P\_{max\_{A}} = \frac{1000 + 1000}{1000} = 2$ and $P\_{min\_{A}} = \frac{1000}{1000 + 1000} = 0.5$, so $Q\_0^2 = \frac{2}{0.5} = 4$.

#### Price Ratio Update

The Price Ratio can be updated by a pool manager. This update is gradual, analogous to updating the amplification factor of a Stable Pool. The pool manager defines a start and end time and a target $Q\_{0\_{target}}$, and then $Q\_{0\_{new}}$ is calculated as an interpolation between the initial and final values, $Q\_{0\_{initial}}$ and $Q\_{0\_{target}}$.

$\sqrt{Q\_{0\_{new}}} = \sqrt{Q\_{0\_{initial}}}(\frac{\sqrt{Q\_{0\_{target}}}}{\sqrt{Q\_{0\_{initial}}}})^{\frac{blockTimestamp - startQ0Time}{endQ0Time - startQ0Time}}$

### Pool Centeredness

As noted above, the main idea of this pool is to manage the price interval such that the market price stays within it as much as possible. The pool won't use an external oracle, so we need a mechanism to determine whether the market price is within the current price interval: `Pool Centeredness`.

`Pool Centeredness` is a number (a percentage) that describes how far the pool balances are from the center of the current interval. The number goes from 0 to 1, where 0 means that the balances are at the edge and 1 means that the balances are exactly in the middle of the current price range, which is the case when the pool is initialized. The number is calculated as follows:

1. First, if $R\_a$ or $R\_b$ are 0, we know that pool centeredness is 0.
2. If not, we calculate $\frac{R\_a}{R\_b}$ and compare with $\frac{V\_a}{V\_b}$. Since the virtual balances were calculated based on the real balances, these rates are the same near the center of the interval.
   1. If $\frac{R\_a}{R\_b} < \frac{V\_a}{V\_b}$, $centeredness = \frac{\frac{R\_a}{R\_b}}{\frac{V\_a}{V\_b}}=\frac{R\_a V\_b}{R\_b V\_a}$

   2. Otherwise, $centeredness = \frac{\frac{R\_b}{R\_a}}{\frac{V\_b}{V\_a}}=\frac{R\_b V\_a}{R\_a V\_b}$

### Pool Centeredness Margin

We could wait for the centeredness to be zero before moving the price interval, but that means we would wait for one of the real balances to be zero, which in practice means no exposure to one of the assets of the pool, and lost trade opportunities. The balance doesn't have to literally go to zero for the pool to get "stuck"; there could also be a dust balance worth less than the gas required to arb it. To avoid this situation, we introduce the concept of Centeredness Margin (see the image above used to illustrate the concept of virtual balances).

Margin is a number (also a percentage) from 0 to 1, very similar to pool centeredness, and helps calculate whether the pool is `IN RANGE` (Pool Centeredness > Margin) or `OUT OF RANGE` (Pool Centeredness ≤ Margin). If the pool is `OUT OF RANGE` , the price interval will be recalculated (which, in practice, means that we will recalculate the virtual balances).

### Daily Price Shift Exponent

The `Daily Price Shift Exponent` is a percentage that defines the speed at which the virtual balances will change per day. A value of 100% (i.e, FP 1) means that the min and max prices will double (or halve) every day, until the pool price is within the range defined by the margin. We use the following formula to calculate the current virtual balance of a token:

$V\_{next} = V\_{current}(1 - \tau)^{n + 1}$

where $\tau$ is a time constant, defined as $\tau = \frac{PriceShiftDailyRate}x$. If we want $V\_{next} = 2V\_{current}$ in the following day, `DailyPriceShiftExponent = 100%`, so we can easily find $x$ as 124649.35015039.

Therefore, $\tau = \frac{PriceShiftDailyRate}{124649.35015039}$.

Using $\tau$ and the seconds passed since the last swap ($n$) we can calculate the target virtual balances:

1. If the current price is closer to $P\_{min\_A}$ ($\frac{R\_a}{R\_b} >= \frac{V\_a}{V\_b}$):

   $V\_{b\_{next}} = V\_{b\_{current}}(1 - \tau)^{n + 1}$

   $V\_{a\_{next}} = R\_a \frac{V\_{b\_{next}} + R\_b}{V\_{b\_{next}}(Q\_0-1) - R\_b}$

2. In the current price is closer to $P\_{max\_A}$ ($\frac{R\_a}{R\_b} < \frac{V\_a}{V\_b}$):

   $V\_{a\_{next}} = V\_{a\_{current}}(1 - \tau)^{n + 1}$

   $V\_{b\_{next}} = R\_b \frac{V\_{a\_{next}} + R\_a}{V\_{a\_{next}}(Q\_0-1) - R\_a}$

In the code, we store $1 - \tau$ for convenient, and refer to it as the `dailyPriceShiftBase`, as it is the base of the exponential function used to update the virtual balances.

If there are no swaps that bring the pool back into range, we need an additional guardrail to prevent the range from shifting “past” the center point. We do this by imposing a minimum value on the “overvalued” token (i.e., the one with the lower balance: `o` = `b` in case 1 above, and `a` in case 2), given by the virtual balance when centeredness = 1:

```
$V_{o_{min}} = \frac{R_{o}}{\sqrt Q_0-1)}$
```

### Price Interval Update

Given the new price ratio ($Q\_{0\_{new}}$), we can calculate the new virtual balances. There are several ways to do this, and we decided to update it keeping the pool centeredness constant. That's because, if pool centeredness is not constant, an update in the price ratio can take the pool from an `IN RANGE`state to an `OUT OF RANGE` state without a user action, so it can introduce inconsistencies when moving the price interval to follow the market price.

To keep the pool centeredness constant, we need to calculate the new virtual balances based on the following (we are using the centeredness if $\frac{R\_a}{R\_b} < \frac{V\_a}{V\_b}$, but a similar derivation applies to the other case):

$centeredness = \frac{R\_aV\_b}{R\_bV\_a}$

$Q\_0 = \frac{P\_{a\_{max}}}{P\_{a\_{min}}} = \frac{L}{V\_aV\_b} = \frac{(R\_a + V\_a)(R\_b + V\_b)}{V\_aV\_b}$

Since we have $R\_a$, $R\_b$, $Q\_{0\_{new}}$ and $centeredness$, we can calculate $V\_a$ and $V\_b$.

1. Isolate $V\_a$ in the $Q\_0$ formula: $V\_a = \frac{R\_a(R\_b + V\_b)}{V\_bQ\_{0\_{new}} - R\_b - V\_b}$
2. Isolate $V\_b$ in the centeredness formula: $V\_b = \frac{R\_bV\_acenteredness}{R\_a}$ (if $\frac{R\_a}{R\_b} > \frac{V\_a}{V\_b}$, `centeredness` goes in the denominator)
3. Replace $V\_a$ formula in the $V\_b$ formula, and the result will be:

$V\_b^2 (Q\_{0\_{new}} - 1) - V\_b (R\_b(1 + centeredness)) - R\_b^2centeredness = 0$

4. Resolve the formula above with Bhaskara to find the value of $V\_b$, then replace the value of $V\_b$ in the $V\_a$ formula.

### Calculation of the Virtual Balances

#### When initializing the pool

During pool creation, pass minimum and maximum prices of A ($P\_{a\_{min}}$ and $P\_{a\_{max}}$), target price $P\_{target}$. The contract also needs to assume an arbitrary $R\_{a\_{max}}'$, which we suggest should be `1000 * FixedPoint.ONE`.

This allows the pool, during creation, to calculate the virtual balances as:

$V\_{a}' = \frac{R\_{a\_{max}}'}{Q\_0 - 1}$

$V\_b' = P\_{a\_{min}}(R\_{a\_{max}}' + V\_a')$

Note, in the equation above, that $Q\_0 = \sqrt\frac{P\_{a\_{max}}}{P\_{a\_{min}}}$. Also, note that $V\_a'$ and $V\_b'$ are scaled according to $R\_{a\_{max}}'$. During the pool initialization, these parameters will be scaled according to the real balances.

Calculate the theoretical balances $R\_a'$ and $R\_b'$ for the default $R\_{a\_{max}}'$.

$R\_b' = \sqrt{P\_{target}V\_b'V\_a'Q\_0} - V\_b'$

$R\_a' = \frac{R\_b' + V\_b' - V\_a'P\_{target}}{P\_{target}}$

Calculate the pool centeredness using the parameters above, and check if the pool centeredness is above the margin. If not, reverts.

#### Balance Ratio Getter

Between pool creation and initialization, the user must be able to calculate the correct token proportions (i.e., the Balance Ratio) needed to ensure the target price is respected. This balance ratio is given by: $\frac{R\_b'}{R\_a'}$.

#### Pool initialization

To initialize the pool, we receive the real balances $R\_a$ and $R\_b$, and need to validate that
$\frac{R\_b}{R\_a}==\frac{R\_b'}{R\_a'}$, with some margin of error (0.01%).

If this is false, revert. Otherwise, calculate the scale of $V\_a$ and $V\_b$, which is $scale = \frac{R\_a}{R\_a'}$. Therefore, $V\_a = scaleV\_a'$ and $V\_b = scaleV\_b'$.

Finally, ensure the price is close enough to the target price, and the centeredness is above margin.

#### On Swap

When executing onSwap, three steps must be performed:

1. Calculate $Q\_{0\_{current}}$. If `blockTimestamp > endQ0Time`, return $Q\_{0\_{target}}$. Else, calculate $Q\_{0\_{current}}$ based on the formula:

   $\sqrt{Q\_{0\_{current}}} = \sqrt{Q\_{0\_{initial}}}(\frac{\sqrt{Q\_{0\_{target}}}}{\sqrt{Q\_{0\_{initial}}}})^{\frac{blockTimestamp - startQ0Time}{endQ0Time - startQ0Time}}$

2. Update the virtual balances as follows, keeping the pool centeredness constant. This won't move the pool `OUT OF RANGE` if there's no swap, which makes off-chain calculations more reliable and optimizes the price interval calculation when the pool is `OUT OF RANGE`.

   a. Calculate the `centerednessFactor` ($C\_f$) using the method described in the [Pool Centeredness](#pool-centeredness) section above.

   b. Calculate $V\_b$. It's a Bhaskara formula (notice that there's no minus sign, to avoid issues with unsigned math):
   \- $a = Q\_{0\_{current}} - 1$
   \- $b = R\_b(1 + C\_f)$
   \- $c = R\_b^2C\_f$
   \- $V\_{b\_{new}} = \frac{b + \sqrt{b^2 + 4ac}}{2a}$

   c. Calculate $V\_a=\frac{R\_aV\_{b\_{new}}}{R\_b \* C\_f}$. Notice that $C = \frac{R\_aV\_{b\_{old}}}{R\_bV\_{a\_{old}}}$, so the $V\_{a\_{new}}$ equation can be simplified to $V\_{a\_{new}} = \frac{V\_{a\_{old}}V\_{b\_{new}}}{V\_{b\_{old}}}$. This simplification is useful, since it allows $V\_{a\_{new}}$ to be calculated with $R\_a = 0$ or $R\_b = 0$.

3. Check whether the pool is `OUT OF RANGE`

   If so, update the virtual balances using the formulas from the [Daily Price Shift Exponent](#daily-price-shift-exponent) section above. If the virtual balances were updated due to Q0 updating, use the new virtual balances.

**IMPORTANT:** Notice that Virtual Balances are not recalculated on every swap. This is because rounding issues in the calculation of virtual balances may lead to inconsistencies with the pool invariant and return more tokens to the user, potentially draining the pool.

Since we do not update the virtual balances on swaps, fee collection causes the invariant to grow slowly as the virtual balances remain constant. This slowly increases the price ratio, which has the effect of de-concentrating liquidity. Note that under these conditions, the price ratio will slowly diverge from what was set by the admin. If this is undesirable, the admin can always reset it to the original value, and it will slowly reconcentrate liquidity to the original range.

#### On Add/Remove Liquidity

When adding or removing liquidity (which can only be done proportionally), we need to increase the virtual balances in the same proportion that we increased the real balances. That will ensure that the token prices don't change.

In the `onBefore[Add|Remove]Liquidity` hooks, calculate the proportion as follows:

$proportion = \frac{bpt\[Out|In]}{totalSupply}$

Use `bptOut` when adding liquidity, and `bptIn` when removing it.

Finally, scale virtual balances A and B by this proportion ($V\_{new} = V\_{old} \* (1 ± proportion)$)

## Calculation of Swap Result

In the equations below, we will replace `Token A` and `Token B` by `Token In`  and `Token Out` .

So, the invariant can be described as

$$
L = (R\_i + V\_i)(R\_o + V\_o)
$$

When a swap occurs, the invariant $L$ is constant, so

$$
L= (R\_i + V\_i + amountIn)(R\_o + V\_o - amountOut)
$$

Isolating amountIn and amountOut in the equation above is a prerequisite for calculating the swap result. Notice that all swaps are calculated after the virtual balances are updated (when the price ratio is changing or the pool is out of range).

### Exact In

$$
(R\_i + V\_i)(R\_o + V\_o) = (R\_i + V\_i + amountIn)(R\_o + V\_o - amountOut)
$$

So, isolating `amountOut` we have:

$$
amountOut = (R\_o + V\_o) - \frac{(R\_i + V\_i)(R\_o + V\_o)}{R\_i + V\_i + amountIn}
$$

We can use the same denominator on the right:

$$
amountOut = \frac{(R\_o + V\_o)(R\_i + V\_i + amountIn) - (R\_i + V\_i)(R\_o + V\_o)}{R\_i + V\_i + amountIn}
$$

Now, if we expand the multiplications, we have:

$$
amountOut = \frac{R\_oR\_i + R\_oV\_i + R\_oamountIn + V\_oR\_i + V\_oV\_i + V\_oamountIn - R\_oR\_i - R\_oV\_i - V\_oR\_i - V\_oV\_i}{R\_i + V\_i + amountIn}
$$

All terms except those involving amountIn cancel out, so the final equation is:

$$
amountOut = \frac{(R\_o + V\_o)amountIn}{R\_i + V\_i + amountIn}
$$

### Exact Out

$$
(R\_i + V\_i)(R\_o + V\_o) = (R\_i + V\_i + amountIn)(R\_o + V\_o - amountOut)
$$

So, isolating `amountIn` we have:

$$
amountIn = \frac{(R\_i + V\_i)(R\_o + V\_o)}{R\_o + V\_o - amountOut} - (R\_i + V\_i)
$$

We can use the same denominator on the right:

$$
amountIn = \frac{(R\_i + V\_i)(R\_o + V\_o) - (R\_i + V\_i)(R\_o + V\_o - amountOut)}{R\_o + V\_o - amountOut}
$$

Now, if we expand the multiplications, we have:

$$
amountIn = \frac{R\_oR\_i + R\_oV\_i  + V\_oR\_i + V\_oV\_i - R\_oR\_i - R\_oV\_i + R\_iamountOut - V\_oR\_i - V\_oV\_i + V\_iamountOut}{R\_o + V\_o - amountOut}
$$

All terms except those involving amountOut cancel out, so the final equation is:

$$
amountIn = \frac{(R\_i + V\_i)amountOut}{R\_o + V\_o - amountOut}
$$
