# Plans and Limits

Three products. The distinction is what meters you.

| | Shared Node | Limitless Node | Dedicated Node |
| --- | --- | --- | --- |
| CU metering | yes | **none** | **none** |
| Rate limit | RPS per plan | RPS tier you pick | none |
| Isolation | shared pool | isolated endpoint | your own node |
| Pricing | monthly plan + CU top-ups | flat monthly/yearly by throughput | monthly/yearly per node |
| Predictability | varies with method mix | fully predictable | fully predictable |

The decision is usually about **forecastability**, not raw capacity. Shared is cheapest
until your method mix makes the bill hard to predict; that is the moment Limitless earns
its price.

## Shared node plans

| Plan | Monthly | CU allocation | RPS | Access tokens | CU top-ups |
| --- | ---: | --- | ---: | ---: | :---: |
| Free | $0 | 50,000 / day | 20 | 2 | no |
| Starter | $49 | 90M / mo (~3M/day) | 250 | 30 | yes |
| Growth | $99 | 185M / mo (~6.2M/day) | 300 | 45 | yes |
| Advanced | $199 | 385M / mo (~12.8M/day) | 450 | 75 | yes |
| Scale | $349 | 700M / mo (~23.3M/day) | 600 | 105 | yes |
| Pro | $499 | 1B / mo (~33.3M/day) | 800 | 150 | yes |
| Premium | $699 | 1.6B / mo (~53.3M/day) | 800 | 225 | yes |
| Enterprise | from $999 | custom | custom | custom | yes |

Check `https://getblock.io/pricing/` for current pricing and annual discounts — treat the
table above as a snapshot, not a quote.

Three things the table does not make obvious:

- **Pro and Premium share the same 800 RPS.** Premium buys CU headroom and tokens, not
  throughput. If you are RPS-bound rather than CU-bound, upgrading from Pro to Premium
  buys you nothing. That is the moment to look at Limitless or Dedicated.
- **Token count is a real constraint.** Free allows 2. A project needing mainnet JSON-RPC,
  mainnet WebSocket, and a testnet is already at 3.
- **CU is pooled across every shared endpoint on the account.** Per-endpoint attribution
  is on you.

Convert CU into calls for the actual chain before advising anyone. On Ethereum, Free is
2,500 `eth_blockNumber` calls a day. See [compute-units-reference.md](compute-units-reference.md).

## Limitless Node

An isolated endpoint with guaranteed RPS and a flat fee. Priced by throughput, so there is
no per-request metering and no CU forecasting.

- CU: no limit
- Rate limit: the RPS tier you select
- Multi-region geo-routing across Europe, USA, and Asia
- Flat monthly or yearly fee, no usage-based charges
- 24/7 priority support, sub-5-minute response target

Configure from Dashboard → Limitless Nodes → Create new node: network, mode (full or
archive — not every network has archive), location, API interface (all supported
interfaces are included), RPS plan, and a 1, 6, or 12 month term.

**Who it is for:** high but predictable volume, where Shared CU billing is hard to forecast
but a full Dedicated node is more than you need. The honest test is whether you can
confidently predict next month's CU bill. If not, the flat fee is worth paying for the
forecastability alone.

## Dedicated Node

Your own node. No CU limit, no rate limit.

- **Performance tiers:** High for latency-sensitive, high-concurrency, or
  business-critical workloads; Standard for typical production. Some chains offer only one
  tier — check the dashboard.
- **Add-ons** are configured at setup and managed afterwards from the node's Add-ons tab.
  Included add-ons cost nothing; advanced ones bill on top of the node price. The
  dedicated-only add-ons (Yellowstone gRPC, Solana Shred) are the reason most teams end
  up here — see [streaming-reference.md](streaming-reference.md).
- **Three tabs per node:** Endpoints (multiple endpoints per node, different API
  interfaces), Add-ons, Statistics (usage breakdown).
- Subscriptions renew on 1, 6, or 12 month terms; the dashboard shows a renewal alert
  widget. Track payment progress under Pricing → Payment History.

## Add-ons on shared nodes

The shared catalogue is deliberately small — confirmed against the live API:

| Add-on | Protocols |
| --- | --- |
| Blockbook | btc, ltc, bch, zec, doge, dash |
| MEV Protected | eth, bsc, base, sol, unichain |
| MEV Protected — Relay | eth only |

Everything richer (Yellowstone gRPC, Shreds streaming, BSC accelerated tooling) requires a
dedicated node. Do not promise a shared-plan user a dedicated-only add-on.

Add-on availability is also per-network, not just per-protocol: Ethereum mainnet carries
the MEV add-ons, Sepolia and Hoodi carry none.

## Billing and credits

**GetBlock Credits** are a USD-denominated prepaid balance usable across everything —
shared subscriptions, dedicated nodes, Limitless plans, CU top-ups, and on-demand products
(Wallet Audit, AML checks, TRON Energy, Solana Shred Streaming, Solana Market Data).

- Prepaid: top up in advance, then spend without a new external transaction each time.
- Appears as a payment option alongside fiat and crypto at checkout.
- **Non-refundable and non-transferable.** Credits cannot be withdrawn to a bank or wallet,
  and cannot move between GetBlock accounts.

Crypto payment goes through NOWPayments, as one-time transactions, in any token NOWPayments
supports at the time. Network fees apply — and if fees are underfunded the payment fails
and the plan does not activate. Tell users to overfund gas rather than trimming it.

## Sizing a workload

Estimate in this order:

1. **RPS at peak**, not average. Rate limits bite on the spike. A 20 RPS ceiling is a
   burst ceiling.
2. **CU per day**: calls/day × chain multiplier × method multiplier × archive modifier.
   See [compute-units-reference.md](compute-units-reference.md).
3. **Token count**: one per protocol × network × API × region × mode.
4. Compare against the table. If RPS fits but CU does not, top up. If CU fits but RPS does
   not, move up a tier — or to Limitless, which is the cheaper answer once you are buying
   tiers purely for throughput.
