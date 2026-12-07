# Solana trading backend starter

Follows a Solana market, runs a strategy, checks risk limits, and simulates a transaction.

**Paper mode only.** It never signs or sends a transaction and never needs a private key.
Use it as a starting point. It is not ready to trade real funds.

## Choose a price source

| | `market-data` (default) | `rpc` |
| --- | --- | --- |
| Uses | Solana Market Data | A shared-node WebSocket |
| Price | Volume-weighted, across supported venues | Approximate, from one pool's balances |
| You need | A Market Data subscription and 1 token (JSON-RPC) | 2 tokens (JSON-RPC and WebSocket) |
| Best for | Running it continuously | Trying it without a subscription |

Set `DATA_SOURCE` in `.env`.

## Run it

Needs Node.js 22 or later.

```bash
cp .env.example .env    # then fill in the values for your price source
npm install
npm run check           # tests everything against the live services
npm start
```

Status: `http://127.0.0.1:8787/health`. It returns 503 when data is stale, when the feed is
reconnecting, or when the kill switch is on.

## Stop all orders

```bash
touch KILL    # every order is rejected while this file exists
rm KILL       # allow orders again
```

## What to change

| To change | Edit |
| --- | --- |
| The trading logic | `src/strategy.ts`. The included strategy is only an example |
| Limits, price interval, and CU budget | `.env` |
| The market | `BASE_MINT` and `QUOTE_MINT` in `.env`. For `rpc`, also `POOL_ADDRESS` (Raydium AMM v4) |
| The price source | Add a class in `src/feeds/` that implements `PriceFeed` |

## Good to know

- **The simulated transaction is a placeholder.** It is a tiny transfer, not a swap. A real
  swap needs a DEX integration.
- **Prices can be corrected.** Market Data arrives before it is final. The starter applies
  corrections, but an order may already have used the earlier price.
- **The price is not a quote.** It ignores the fees and slippage of your own order.
- **It stops at a CU budget.** `CU_BUDGET` limits the estimated shared-node usage per run, and
  restarting resets the count. With `market-data`, only simulations count.
- **`rpc` uses CU quickly.** Every event costs about 50 CU. The default pool was measured at 2
  to 6 events a second, or roughly 9 to 28 million CU a day. On the Free plan (50,000 CU a
  day), set `CU_BUDGET=20000` and keep runs short.
- **The paper position resets on restart.** Nothing is stored on disk.
