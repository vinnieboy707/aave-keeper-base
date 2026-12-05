# /concepts/explore-available-balancer-pools/weighted-pool/weighted-math.md

## Weighted Math

### Overview

Weighted Math is designed to allow for swaps between any assets whether or not they have any price correlation. Prices are determined by the pool balances, pool weights, and amounts of the tokens that are being swapped.

Balancer's Weighted Math equation is a generalization of the $x\*y=k$ constant product formula, accounting for cases with $n \geq2$ tokens as well as weightings that are not an even 50/50 split.

For more formulas and derivations of the below formulas, please refer to the [Balancer Whitepaper](/whitepaper.pdf).

### Implementations

#### TypeScript

Developers can use the TypeScript math implementations used by the Smart Order router (equivalent v2 reference).

* [weightedMath.ts](https://github.com/balancer/balancer-sor/blob/john/v2-package-linear/src/pools/weightedPool/weightedMath.ts)

#### Python

There are also Python implementations in progress

* [weightedMath.py](https://github.com/officialnico/balancerv2cad/blob/main/src/balancerv2cad/WeightedMath.py)

### Invariant

The value function $V$is defined as:

<!-- prettier-ignore -->

$$
V= \prod\_t B\_t^{W\_t}
$$

Where

* $t$ ranges over the tokens in the pool
* $B\_t$ is the balance of the token in the pool
* $W\_t$​is the normalized weight of the tokens, such that the sum of all normalized weights is 1.

### Spot Price

Each pair of tokens in a pool has a spot price defined entirely by the weights and balances of just that pair of tokens. The spot price between any two tokens,$SpotPrice^o\_i$, or in short $SP^o\_i$, is the ratio of the token balances normalized by their weights:

<!-- prettier-ignore -->

$$
SP^o\_i = \frac{\frac{B\_i}{W\_i}}{\frac{B\_o}{W\_o}}
$$

* $B\_i$ is the balance of token $i$, the token being sold by the swapper which is going into the pool
* $B\_o$ is the balance of token $o$, the token being bought by the swapper which is going out of the pool
* $W\_i$ is the weight of token $i$
* $W\_o$ is the weight of token $o$

#### Spot Price with Swap Fees

When we consider swap fees, we do exactly the same calculations as without fees, but using $A\_i \cdot (1-swapFee)$ instead of $A\_i$ since fees are taken out of the input amount. The equation then becomes:

<!-- prettier-ignore -->

$$
SP^o\_i = \frac{\frac{B\_i}{W\_i}}{\frac{B\_o}{W\_o}} \cdot \frac{1}{1-swapFee}
$$

### Swap Equations

#### outGivenIn

When a user sends tokens $i$ to get tokens $o$, all other token balances remain the same. Therefore, if we define $A\_i$ and $A\_o$ as the amount of tokens $i$ and $o$ exchanged, and since the value function $V$ must be constant before and after the swap, we can calculate the amount $A\_o$ a users gets when sending $A\_i$.

<!-- prettier-ignore -->

$$
A\_o = B\_o \cdot \left(1-\left(\frac{B\_i}{B\_i + A\_i}\right)^{\frac{W\_i}{W\_o}}\right)
$$

\::: info
If you're computing this value yourself, remember that the pool collects swap fees as a percentage of the **input token**. In the equation above,$A\_i$ is the amount that the pool actually swaps into the output token, not the amount sent by a swapper, $A\_{sent}$. To calculate through, we must compute:$A\_i = A\_{sent} \* (1-swapFee)$
\:::

#### inGivenOut

It is also very useful for swappers to know how much they need to send of the input token $A\_i$ to get a desired amount of output token $A\_o$:

<!-- prettier-ignore -->

$$
A\_i = B\_i \cdot \left(\left(\frac{B\_o}{B\_o - A\_o}\right)^{\frac{W\_o}{W\_i}}-1\right)
$$
