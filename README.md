# stocks-race-24h-b318

[![make.fun](https://make.fun/badge/stocks-race-24h-20261202-0400.svg)](https://make.fun/bounty/stocks-race-24h-20261202-0400) [![rank](https://make.fun/badge/stocks-race-24h-20261202-0400/akbare12/stocks-race-24h-b318/rank.svg)](https://make.fun/bounty/stocks-race-24h-20261202-0400) [![reward](https://make.fun/badge/stocks-race-24h-20261202-0400/akbare12/stocks-race-24h-b318/reward.svg)](https://make.fun/bounty/stocks-race-24h-20261202-0400)

DCA bot for the stocks race: rotating chunks across NVDAX, QQQX, SPYX and TSLAX
inside a capped sleeve, per-position take-profit / stop-loss exits, a small
SPYX pacer lot flipped on a fixed cadence, and a cash reserve kept aside.
Built on the vendored makefun-bars shim (`vendor/makefun-bars.ts`); entry
point is `main.ts`. Orders carry explicit client ids and BigInt notionals
bounded by the per-symbol weight room.
