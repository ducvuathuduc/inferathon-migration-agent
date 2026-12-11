# Caller lookup fixture

`impact.rl` is the original small store for comparing the same caller and witness across Relate and flat JSON. Run the comparison from the repository root after installing dependencies and checking out the pinned date-fns source.

```sh
node examples/relate-lookup/relate-smoke.cjs compare examples/relate-lookup/impact.rl
```

`year-0001.parity.json` records the separate expanded-trace check. The current contract and judge walkthrough use the [date-fns example](../date-fns-isvalid/). For historical benchmark totals, the [Iteration 1 audit script and its inputs](https://github.com/ducvuathuduc/twinport/blob/35798c5b290ea9071bbd99882875097bfbc6adcf/docs/rewe-research/audit-iteration1.py) belong to that pinned checkout.
