# /data-and-analytics/data-and-analytics/balancer-api/pools-with-tvl.md

## Query all pools on Arbitrum and Avalanche that have TVL greater than $10k

```graphql
{
  poolGetPools(where: {chainIn: [AVALANCHE, ARBITRUM], minTvl: 10000}) {
    id
    address
    name
  }
}
```
