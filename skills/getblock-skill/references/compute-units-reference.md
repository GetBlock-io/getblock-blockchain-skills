# Compute Units

Shared Node billing is CU-based, not request-based. Limitless and Dedicated nodes have no
CU metering at all — this page applies to Shared nodes only.

## The formula

```bash
Total CU = Chain Multiplier × Method Multiplier × Archive Modifier
```

| Term | Meaning |
| --- | --- |
| Chain Multiplier | Per-network constant reflecting protocol complexity, data size, and infra cost |
| Method Multiplier | Per-method constant reflecting how heavy the call is on a node |
| Archive Modifier | `1` for full-node endpoints, `2` for archive-enabled endpoints |

Worked example, `debug_traceTransaction` on Ethereum:

```bash
full node:  20 × 2 × 1 =  40 CU
archive:    20 × 2 × 2 =  80 CU
```

## The thing to say out loud first

**A CU is not a request.** On Ethereum, the cheapest possible call costs 20 CU.

```bash
Free plan   50,000 CU/day  ÷ 20  =  2,500 eth_blockNumber calls/day on Ethereum
                           ÷ 40  =  1,250 debug_traceTransaction calls/day
Starter     90M CU/month   ÷ 20  =  4.5M  eth_blockNumber calls/month
```

On Moonbeam or Sei (multiplier 300) the same Free plan buys **166** `eth_blockNumber`
calls a day. Same plan, 15× less capacity, entirely because of the chain.

Quote CU, then convert for the specific chain. Quoting "50,000 free calls a day" is wrong
on every chain and a developer will find that out on day two.

## Chain multipliers

Published values. Do not interpolate for a chain that is not listed — ask or check
`https://getblock.io/pricing/compute-units/`.

| Multiplier | Chains |
| ---: | --- |
| 10 | Algorand, Bitcoin, Bitcoin Cash, Dash, Dogecoin, Ethereum Classic, Litecoin, Near, Rootstock, Sonic, Telos, Zcash |
| 20 | Aptos, Arbitrum, Avalanche, BNB Smart Chain, Base, Blast, Cosmos, Cronos, Ethereum, Flow, Gnosis, Harmony, Kaia, Linea, OKT, Optimism, Polygon, Polygon zkEVM, Tezos, Tron, XRP, opBNB |
| 30 | Allora, Avail, Bahamut, Chiliz, Zilliqa, Xphere |
| 50 | 0g, Akash, Atleta, Berachain, Bitlayer, Botanix, Cardano, Core, Cronos zkEVM, Etherlink, Flare, Goat, Gravity, IOTA, IOTA EVM, Immutable zkEVM, Matchain, Metis, Midnight, Monad, Movement, Nervos, Oasis, Rollux, Siacoin, Solana, Somnia, Soneium, Stacks, Stellar, Swellchain, TON, Taiko, Tenet, XDC, Xai, Zora |
| 60 | Kusama, Polkadot |
| 80 | ZKsync |
| 100 | Arbitrum Nova, Celo, Corn, Ink, Lens, Scroll, Shiba Inu, StarkNet, Sui, TAC, Unichain |
| 140 | Filecoin |
| 180 | Ronin |
| 200 | B3, Electroneum, Incentiv |
| 300 | Moonbeam, Sei |

Note the spread: **Moonbeam costs 30× Bitcoin per equivalent call.** Chain choice is a
cost decision, not only a technical one.

## Method multipliers

Only a sample is published in the docs. These are the confirmed Ethereum values:

| Method | Method multiplier | Total CU on Ethereum (full) |
| --- | ---: | ---: |
| `eth_blockNumber` | 1 | 20 |
| `eth_getTransactionByHash` | 1 | 20 |
| `debug_traceTransaction` | 2 | 40 |
| `debug_traceBlock` | 2 | 40 |
| `trace_call` | 2 | 40 |
| `trace_transaction` | 2 | 40 |
| `txpool_status` | 2 | 40 |
| `trace_replayTransaction` | 4 | 80 |

**The complete method table is not in the documentation.** It lives at
`https://getblock.io/pricing/compute-units/`. For any method not listed above, say the
multiplier is unpublished and point there — do not estimate from a similar-looking method.
Treat an unlisted method as unknown rather than assuming a multiplier of 1.

Observable pattern, useful for reasoning but not for quoting: reads that touch one record
are 1, anything that replays or traces execution is 2, full replay is 4.

## Archive modifier

**Applied to every request on an archive endpoint**, including `eth_blockNumber`, which
needs no historical state whatsoever.

| Method | Full endpoint | Archive endpoint |
| --- | ---: | ---: |
| `eth_blockNumber` | 20 | 40 |
| `debug_traceTransaction` | 40 | 80 |
| `trace_replayTransaction` | 80 | 160 |

So an application pointed entirely at an archive endpoint pays double for its health
checks, its balance reads, and everything else. Split the traffic: full-node endpoint by
default, archive endpoint only for the queries that need history.

## CU balance rules

- **Plan CUs expire.** The monthly allocation is valid for the current billing cycle and
  resets on renewal. It does not carry over.
- **Top-up CUs carry over**, as long as the subscription stays active and renews on time.
- On the Free plan CUs renew **daily** and unused ones are lost. There is no top-up on
  Free — the only way up is a paid plan.
- The CU balance is shared across **all** endpoints under the Shared Nodes tab. One
  runaway script drains the budget for every other endpoint on the account.

That last point deserves a design response: use separate endpoints per environment so you
can attribute spend, and monitor the balance rather than discovering it at zero.

## Reducing CU spend

Ordered by how much they typically save:

1. **Stop sending normal traffic to archive endpoints.** Instant 2× on the affected
   traffic. This is the big one.
2. **Batch JSON-RPC calls.** A batch is still billed per call, but it removes round trips
   and makes RPS limits far easier to live within.
3. **Cache immutable data.** A finalised block, a mined transaction receipt, and a token's
   decimals never change. Re-fetching them is pure waste.
4. **Prefer specific methods over trace methods.** `trace_replayTransaction` costs 4× what
   `eth_getTransactionByHash` costs. Reach for tracing when you need execution detail, not
   as a default.
5. **Pick the cheaper chain when the work is chain-agnostic.** Indexing equivalent data
   from an L2 at multiplier 20 rather than 100 is a 5× difference.
6. **Poll less.** A 1-second poll on Ethereum is 20 CU × 86,400 = 1.73M CU/day, which
   exceeds a Starter plan's daily share on its own. Use WebSocket subscriptions instead.
   Subscribe to something specific: on Solana shared nodes each event received is billed
   like a call (50 CU, measured 2026-12-07), so a busy subscription can cost more than a
   slow poll.

That last calculation is worth running in front of anyone who asks why their bill is high.
It is almost always polling.
