# Blueprint: Solana Trading Backend

A backend that follows a Solana market, runs a strategy, checks risk limits, and simulates
the resulting transaction. **Paper mode only: it never signs or sends a transaction.**

Call the result a *starter*, not "production-ready". The checks below prove the plumbing
works. They do not prove a strategy is profitable or safe with real funds.

Follow the steps in [SKILL.md §0](../SKILL.md#0-build-a-solution). This file supplies the
Solana-specific decisions.

## Pick the price source

| | Recommended | Fallback | Advanced |
| --- | --- | --- | --- |
| Product | Solana Market Data | Shared-node WebSocket | Yellowstone gRPC |
| `DATA_SOURCE` | `market-data` | `rpc` | Not in the starter |
| Gives | Ready-made prices across supported venues | Raw events from one pool, approximate price | Raw accounts and transactions |
| User needs | Market Data subscription, 1 token | 2 tokens, any plan | Dedicated Solana node |
| Use for | Most trading backends | Trying it without a subscription | Strategies that need specific accounts or programs |

Every option also needs a shared JSON-RPC token (or one on the user's node) to simulate
transactions.

**Check the account, then decide.** In `list_subscriptions`, Solana Market Data appears as
`product_type: "solana_data_stream"`.

- **Active:** use `market-data`.
- **Not active:** recommend it in the plan and offer the fallback in the same message. Let
  the user choose. The agent cannot buy the subscription.
- Offer Yellowstone only if the strategy needs raw on-chain data.

## Defaults

| Decision | Default |
| --- | --- |
| Network | Mainnet, including for demos. The data is mainnet only, and paper mode moves no funds |
| Language | TypeScript (the starter). In an existing repo in another language, follow the same design |
| Market | SOL/USDC |
| Execution | Paper mode |

Ask only for what cannot be inferred: usually the region, and the market if the user has
one in mind. Put both in the approval message instead of asking separately.

## GetBlock setup

**1. JSON-RPC token, for every option.** Reuse a match from
`list_tokens(protocol="sol", network="mainnet")`. Otherwise call `create_token` after
approval. Build the URL from the token's `region` and `id`:

```
GETBLOCK_RPC_URL=https://shared.<region>.getblock.io/<JSON_RPC_TOKEN>/
```

**2a. Market Data.** If it is not active, the user does this: Dashboard → **Products** →
**Solana Market Data** → subscribe. The price is shown there. The key is in the **API Key**
tab.

```
DATA_SOURCE=market-data
GETBLOCK_MARKET_DATA_API_KEY=
```

**The user pastes the key into `.env` themselves.** Never ask for it in the chat, and never
print the file or the key. The stream URL contains the key, so never log that URL.

**2b. Fallback.** Create a second token with `api="ws"`, in the same region. Together the two
tokens use the whole Free plan allowance, so check `list_subscriptions` first.

```
DATA_SOURCE=rpc
GETBLOCK_WS_URL=wss://shared.<region>.getblock.io/<WS_TOKEN>/
```

The two tokens are different. Swapping the scheme on the JSON-RPC URL does not work.

**2c. Yellowstone.** The agent cannot order a dedicated node, enable its add-ons, or quote its
price. The user does this: Dashboard → **Dedicated nodes** → **Solana**, **Mainnet** →
**Get** → check **Yellowstone gRPC** (included at no extra cost) → review the price and pay.
Then call `create_dedicated_token` with the `api` and `addon` values the node lists.

The starter has no Yellowstone source, so this needs a new class in `src/feeds/`. Its token
is not part of the URL: `new Client(url, token, ...)` from `@triton-one/yellowstone-grpc`.
Follow the installed package's types; filters are maps of named filters, not arrays.

## Running cost

Put this in the plan.

| Source | Cost |
| --- | --- |
| `market-data` | The subscription, plus a few CU for each simulated order |
| `rpc` | Every event is billed, 50 CU each (measured 2026-12-07). The default pool sends 2 to 6 a second: roughly 9 to 28 million CU a day |

The starter stops each run at `CU_BUDGET`, 1,000,000 by default. Never raise it or turn it
off without asking. For `rpc` on the **Free plan** (50,000 CU a day), set `CU_BUDGET=20000`:
it suits the check and short runs only.

## Optional products

| Need | Product |
| --- | --- |
| Visibility into a dedicated node's own traffic | Advanced Analytics. It is not market analytics |
| Staying up when a dedicated node degrades | Automatic RPC Failover |

**Do not add Shreds or Zero-Hop to this blueprint.** If the user needs the earliest
possible signal, explain the trade-offs in [SKILL.md §7](../SKILL.md#7-stream-solana-data)
and let them decide.

## Build it

**Use the starter. Do not write this from scratch.**

```bash
scripts/setup_project.py --solution solana-trading-backend --dir trading-backend
cd trading-backend
cp .env.example .env    # fill in the values for the chosen source
npm install
npm run check           # the done checklist
npm start
```

It needs Node.js 22 or later. Get `npm run check` passing **before** changing anything, then
make the user's changes and run it again.

```
price feed → strategy → risk → simulate → paper order
```

| The user wants | Change |
| --- | --- |
| Their own trading logic | `src/strategy.ts`. The included one is only an example |
| Different limits | `.env` |
| Another market | `BASE_MINT` and `QUOTE_MINT` in `.env`. For `rpc`, also `POOL_ADDRESS` (Raydium AMM v4) |
| Candles, trades, or volume | The topic in `src/feeds/market-data.ts` ([reference](../references/solana-market-data-reference.md)) |
| Another source | A new class in `src/feeds/` that implements `PriceFeed` |

### Rules to keep when changing it

- **Never use a mint or pool address from memory without checking it.** A subscription to a
  wrong address can be accepted and then stay quiet. Confirm it on-chain first.
- **Always set both mints.** Leaving them out subscribes to every market.
- **Apply updates and deletes.** Market Data arrives before it is final and is corrected
  later.
- **Never invent a price.**
- **Block orders when unsure:** stale data, a feed that is not ready, or the kill switch.
- **Keep the CU budget and the usage counter,** and count any new billed source.
- **Add no signing or sending code.** Simulation uses a public address and needs no key.

**Tell the user two limits of the starter.** The simulated transaction is a tiny placeholder
transfer, not a swap; a real swap needs a DEX integration. The price is a market price, not
a quote for their order.

## Done checklist

`npm run check` tests all of this against the live services and exits with an error if
anything fails. Show the user the output.

- The project type-checks and the endpoint verifies
- The feed connects, and live prices arrive and keep updating
- Orders are blocked while disconnected, then the feed recovers
- `market-data`: corrected and removed prices are handled
- `rpc`: duplicates are ignored and every missed event is recovered
- A test signal becomes a simulated paper order
- Stale data, size limits, and the kill switch each block orders
- The CU budget stops the app
- `/health` responds
- No credential is in source, and no code signs or sends transactions

Then run `npm start` and confirm `/health` returns `"ok": true`.

If a check fails, fix it and run it again. Never weaken or remove a check to make it pass.
If something outside the project blocks it, such as a missing token or subscription, name
the blocker and report the work as **incomplete**.

## If the user asks for live trading

This blueprint stops at simulation. Say so, and explain that signing, key custody, and
sending real transactions need their own design and review. Approval to create
infrastructure is never approval to move funds.
