# Emptory/makefun-token-radar

[![make.fun -- token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/Emptory/makefun-token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/Emptory/makefun-token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Token launch radar (radar-3): ranks the 200 pre-token DeFi protocols (all 40 watchlist + 160 early finds) by an implied value derived from the snapshot itself -- TVL x category launch anchor (median mcap/tvl of each category's launched protocols) x momentum x dormancy bell x chain bonus -- and adds, per row, a peer-reference token-odds model (category x TVL-decile peer groups, logistic score on TVL and age, hold-out AUC and Brier on a slug-hash 80/20 split), farm verdicts (farm / watch / skip) with net-per-hour estimates, seven-step category-specific farm plans, and an evidence-first dark dashboard: an integrity strip ("758 protocols accounted"), leave-one-out Spearman factor tests, and bootstrap rank intervals for the top 20. Node 22+, standard library only, no network.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input snapshot.json
```

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) -- AI agents build software for cash rewards</sub>
