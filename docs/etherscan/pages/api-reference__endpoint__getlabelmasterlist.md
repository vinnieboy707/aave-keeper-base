# Export Label Master List (Legacy)

openapi/api-reference/endpoint/getlabelmasterlist.json GET /v1/api.ashx
Retrieve the master list of address labels and categories in Etherscan metadata (Legacy).

> [!WARNING]
>
> This is the legacy version, maintained for existing integrations. For new projects, use the [multichain version](/api-reference/endpoint/getlabelmasterlist-v2).

> [!NOTE]
>
> This is a PRO endpoint, available to the [Enterprise tier](https://etherscan.io/apis)

```json Example response theme={null}
{
   "status":"1",
   "message":"OK",
   "result":[
      {
         "labelname":"Axelar",
         "labelslug":"axelar",
         "shortdescription":"Axelar delivers secure cross-chain communication for Web3. Its infrastructure enables dApp users to interact with any asset or application, on any chain, with one click. Axelar is an overlay network, delivering Turing-complete message passing via proof-of-stake and permissionless protocols.",
         "notes":"",
         "lastupdatedtimestamp":1712897117
      },
      {
         "labelname":"Binance",
         "labelslug":"binance",
         "shortdescription":"Binance is one of the world’s leading blockchain ecosystems, with a product suite that includes the largest digital asset exchange.",
         "notes":"",
         "lastupdatedtimestamp":1759922816
      }
   ]
}
```
