# Verify with Remix

Verify a smart contract on Etherscan using the Remix contract verification plugin.

[**Remix**](https://remix.ethereum.org/) is a no-frills, just works in your browser Solidity development tool.

## Activate

Once you've written and deployed your contract, click on the **Plugin Manager** and select **Contract Verification**.

![Remix homepage](https://mintcdn.com/etherscan/T1KjV-_fSmvoQ9iv/images/remix.png?fit=max\&auto=format\&n=T1KjV-_fSmvoQ9iv\&q=85\&s=3bccb8e28bebeb7b7127ac7ba2e72576)

## Add an API Key

The Etherscan verification plugin requires an API key because grumpy bots yell at us on a daily basis.

Click the "Enable" link and add your key, leave the rest as default.

![Remix add key](https://mintcdn.com/etherscan/T1KjV-_fSmvoQ9iv/images/remix-add-key.png?fit=max\&auto=format\&n=T1KjV-_fSmvoQ9iv\&q=85\&s=f8b7485653e56a47230d3ebab0bf97d1)

## Verify

Fill in the chain, contract address, and contract name that you deployed.

Now that the Etherscan checkbox is enabled, click Verify. Without this, the contract won't show as verified on Etherscan's explorer.

![Remix verify](https://mintcdn.com/etherscan/T1KjV-_fSmvoQ9iv/images/remix-verify.avif?fit=max\&auto=format\&n=T1KjV-_fSmvoQ9iv\&q=85\&s=b4265f5963aa6077cbd203a8bd866cce)

Once verified, you will see a happy green ✅.

![Remix verified](https://mintcdn.com/etherscan/T1KjV-_fSmvoQ9iv/images/remix-verified.avif?fit=max\&auto=format\&n=T1KjV-_fSmvoQ9iv\&q=85\&s=aaa54005623b0fa77bbdbb589e23ec0c)

> *This open source integration was shipped by* [**@manuelwedler**](https://github.com/manuelwedler) *and the Remix team*.
