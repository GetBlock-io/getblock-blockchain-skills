# Solana Market Data

Normalised Solana market data. GetBlock collects transactions across trading venues,
decodes swaps, normalises them, and continuously computes market metrics — you consume
results instead of building and maintaining that pipeline.

## Setup

1. Log in, go to **Products → Solana Market Data**.
2. Subscribe with card, crypto, or prepaid credits.
3. The API key is enabled for Solana Market Data once the subscription is active. Create
   one in the **API Key** tab if you do not have one.
4. Explore in the **Playground** before writing code — pick a method, a pair, and
   parameters, then run the query or stream and inspect the shape.

## Choosing a pair

Data is per token pair, addressed by mint:

- **base mint** — the asset being analysed
- **quote mint** — the asset pricing it

SOL/USDC means the SOL mint as base and the USDC mint as quote. The chosen pair applies
across every method.

## Methods

| Method | Best for |
| --- | --- |
| **Trades** | Individual normalised trades |
| **Blocks** | Market activity aggregated by Solana slot |
| **VWAP** | Volume-weighted average price |
| **TWAP** | Time-weighted average price |
| **Volume** | Trading activity and traded volume |
| **OHLCV** | Candles for charting |
| **Token** | Mint metadata — name, ticker, decimals, supply |

## Transports

| Transport | Use when |
| --- | --- |
| **HTTP** | A single response or the latest value — current VWAP, recent trades, app startup |
| **WebSocket** | Continuous live updates — dashboards, trading UIs, live charts |
| **gRPC** | Server-side streaming, or an existing Yellowstone-style integration |

The gRPC surface exists so teams already running a Yellowstone-style workflow can consume
processed market data without changing their streaming model.

## Subscribing

Streaming methods use `getblock_subscribe` with one structured request object. `source` is
`"market"` and `topic` selects the method; method parameters sit in a nested `params`.

### OHLCV parameters

| Field | Type | Required | Meaning |
| --- | --- | :---: | --- |
| `base` | string | no | Base58 mint of the base token. **Omit to receive every market.** |
| `quote` | string | no | Base58 mint of the quote token. Omit for every market. |
| `window` | string | yes | `1s`, `10s`, `30s`, `1m`, `5m`, `30m`, `1h`, `2h`, `4h`, `6h`, `8h`, `12h`, `24h` |
| `hydrate` | integer | no | Row set size to maintain, 1–100. Sent as an initial snapshot, then held at that size. |
| `throttle` | string | no | Minimum interval between pushes — a positive integer plus `ms`, `s`, `m`, or `h` |

Omitting `base` and `quote` subscribes to **every market**. On a busy chain that is a
firehose. Set them unless you mean it.

## The candle revision rule

The active candle is **revised in place**:

1. It arrives in `inserts` before its window closes.
2. It is re-sent in `updates` under the **same id** as more trades land.

**Redraw the candle on each update. Do not append.** Appending produces a chart with
duplicate bars for the current window — the most common bug on this API, and it looks like
a data problem rather than a client problem.

Treat `id` as the identity of a candle, not as an event identifier.

## Token metadata

The `token` method resolves mint addresses to display data. Use it for:

- resolving a mint to a name and ticker in a UI
- reading decimal precision to convert raw amounts to human-readable values
- tracking supply changes
- enriching trade and candle rows, which carry mint addresses rather than symbols

That last one is the practical reason it exists: every other method returns mints, so a
UI that shows symbols needs this alongside.

## Notes

- Use `hydrate` to render a populated chart immediately on connect rather than waiting for
  the first live window to close.
- Use `throttle` to protect a browser client from a 1-second window on a busy pair.
- Metric definitions, for writing accurate copy: **VWAP** is volume-weighted average price;
  **TWAP** is time-weighted average price; **OHLCV** is open, high, low, close, volume.
