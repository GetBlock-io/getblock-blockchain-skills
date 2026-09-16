# Real-Time Streaming

Three products, different latency positions on the same pipeline. Both Solana options
require a **dedicated node** (Shreds also has a standalone credit-based mode).

## Where each sits

```
Leader validator
   │  packs a block, splits it into shreds
   ├──────────────► Shreds Streaming (UDP)        earliest — pre-confirmation
   │                                               ~100-500ms ahead
   ▼
Turbine (stake-weighted propagation)
   ▼
Reassembly + commitment level
   ├──────────────► Yellowstone gRPC              confirmed, structured
   └──────────────► Standard RPC / WebSocket      confirmed, request-response
```

Everything downstream of Turbine waits for reassembly and a commitment level. Shreds
streaming skips that wait by reading at the source.

## Solana Shreds Streaming

A Solana leader does not publish a finished block at once. It splits the data into
fragments called **shreds** and streams them across the network through Turbine, Solana's
stake-weighted propagation layer. Other validators receive shreds and reassemble them.

Shreds streaming delivers those raw fragments straight from validators over **UDP**, before
the block is assembled — roughly **100 to 500 milliseconds** before a standard
commitment-based feed reports the same activity. You decode shreds into transaction intent
as the leader is packing it: signatures, accounts, instructions, slot numbers.

**Modes:** attached to your Solana dedicated node, or standalone credit-based with no node.
**Regions:** `eu-central-1`, `us-east-1`, `ap-southeast-1`.
**Catalogue:** Shreds is an *extra service for dedicated nodes*, not an add-on — see
[addons.md](addons.md) for why that distinction matters when quoting it.

### Be honest about what this data is

This is **pre-confirmation** data, and accuracy here matters more than the latency number:

- It is **intent**, not outcome. A transaction seen in shreds may never land, may fail, or
  may be reordered.
- **UDP does not guarantee delivery or ordering.** Handle gaps and out-of-order fragments.
- You are decoding a wire format, not consuming a normalised API. Budget for that.

Anything built on it must reconcile against a confirmed source. Use shreds for the early
signal and a commitment-based feed for truth. Marketing the latency without the
pre-confirmation caveat produces integrations that lose money and blame the provider.

**StreamFirst** is the same mechanism in GetBlock's Solana advanced data tools: direct
shred reception over UDP, and early state reconstruction before full confirmation and
standard RPC distribution.

### Use cases where the 100–500ms genuinely pays

Latency-sensitive trading, MEV, liquidation bots, and launch sniping — cases where acting
on likely-but-unconfirmed intent has positive expected value. For indexing, analytics, or
accounting, it does not; use Yellowstone or standard RPC, which give you confirmed data
without the reconciliation burden.

## Yellowstone gRPC

Solana Geyser streaming, as a **dedicated node add-on**. Structured, confirmed, and far
easier to consume than shreds.

| Stream | Contents |
| --- | --- |
| Accounts | Real-time account updates — lamports, owner, data |
| Transactions | Full transaction data with metadata and instruction details |
| Blocks | Block metadata — slot, parent slot, timestamp |
| Slots | Slot notifications as the leader processes them |
| Block Meta | Block metadata with transaction counts and execution status |

### Enabling it

1. Dashboard → **Dedicated nodes** tab.
2. Under **Protocol** select Solana, set network to Mainnet, click **Get**.
3. At **Select API and Add-ons**, check **Yellowstone gRPC**.
4. Complete payment and finish setup.

For an existing node, add it from the node's **Add-ons** tab and create an endpoint there.

**Not available on shared plans.** Do not offer it to a shared-plan user — the correct
answer is that it requires a dedicated node. On one, it is **included at no extra cost**.

**gRPC does not work in browsers.** Yellowstone is for backend services and server-side
applications; do not scaffold it into a frontend.

## BSC Advanced Tooling

BSC-specific: an accelerated dedicated node, private mempool submission with priority fees,
Multicall3, and streams. Stream tiers:

| Tier | Concurrent streams | Throughput |
| --- | ---: | ---: |
| Standard | 5 | 1,000/sec |
| Pro | 20 | 10,000/sec |
| Enterprise | unlimited | unlimited |

Contact support to change tier.

For private-mempool submissions, builder selection matters — `mev_builders` such as
`48club` and `bloxroute` can be specified. If a transaction is not included, the usual
causes are a tip too low, rate limiting, or an invalid transaction; simulate first.

## Choosing

| Need | Product |
| --- | --- |
| Earliest possible signal, can tolerate unconfirmed intent | Shreds Streaming |
| Confirmed real-time Solana data, structured | Yellowstone gRPC |
| Request-response, moderate volume | Standard RPC / WebSocket |
| BSC priority transactions, private mempool | BSC Advanced Tooling |
