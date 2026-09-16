# Add-ons and Extra Services

GetBlock publishes **two separate catalogues**, and conflating them is the easiest mistake
to make here. An add-on extends a node with a capability tied to **one chain or chain
family**. An extra service extends the **dedicated node itself** and is available on every
blockchain.

| | Add-ons | Extra Services for Dedicated Nodes |
| --- | --- | --- |
| Scope | Blockchain-specific — offered only when the node runs a supporting chain | Chain-agnostic, with Solana Shreds the one exception |
| What it adds | A second API layer, an indexer, a bundler, a private mempool, a stream | Analytics, routing, security, and delivery around the node |
| Plans | Shared plans get three of them; the rest need a dedicated node | Dedicated node only |
| Price | Included at no cost, or advanced and billed on top, depending on configuration | $199/mo each; Nonstandard Client Support $500/mo; Shreds on request |
| Docs | `/add-ons/overview` | `/extra-services-for-dedicated-nodes/overview` |

Both are configured at the dedicated-node configurator's **Select API and Add-ons** step,
or afterwards from the node's **Add-ons** tab, where you can also cancel one or create an
endpoint for it.

**Extra-service prices are explicitly preliminary** and add to the node subscription rather
than replacing it. Verify before quoting one to a customer.

---

## Add-ons (blockchain-specific)

| Add-on | It solves | Chain |
| --- | --- | --- |
| Beacon API | `eth_*` cannot see validators, slots, or finality | Ethereum |
| Blockbook | A plain node cannot answer address or wallet queries | UTXO chains |
| ERC-4337 | Standard clients do not serve account-abstraction methods | EVM |
| Overlay Methods | Data a contract never emitted does not exist on-chain | EVM |
| MEV Protection | Bots see your transactions in the public mempool | EVM |
| Yellowstone gRPC | Standard RPC and WebSocket report Solana events too late | Solana |

### What the Admin API actually exposes

`list_addons` returns the **shared-node** catalogue, and it is three items — verified
against the live API:

| Add-on | id | Protocols |
| --- | --- | --- |
| Blockbook | `blockbook` | btc, ltc, bch, zec, doge, dash |
| MEV Protected | `mevprotected` | eth, bsc, base, sol, unichain |
| MEV Protected — Relay | `mevprotectedrelay` | eth only |

These are the only values `create_token` accepts for `addon`. Beacon API, ERC-4337, and
Overlay Methods appear in the docs catalogue but not in this API response — they are
dedicated-node configurator items, not shared-node token options. **Trust the API over the
docs when they disagree**, and confirm with `get_protocol` before promising any of them:
availability is per **network**, not per protocol. Ethereum mainnet carries both MEV
add-ons; Sepolia and Hoodi carry none.

### Beacon API — Ethereum

Since the Merge an Ethereum node runs as two coupled clients. The execution layer serves
the familiar `eth_*` methods; the consensus layer runs Proof-of-Stake. A standard node
exposes only the execution layer. This add-on opens the consensus layer alongside it, so
one node answers both.

It returns what `eth_*` cannot: slots, epochs, and finalization status; validator balances,
statuses, entry and exit queues, and effectiveness; attestations, sync committees, and
block proposals. Query a validator by index and you get its status, balance, and queue
position — there is no execution-layer method that can answer this, because the execution
layer has no concept of a validator.

**Reach for it when** the user runs a staking provider, a validator dashboard, or
PoS analytics.

### Blockbook — UTXO chains

A Bitcoin-type node tracks unspent outputs but does not organize them by address, so it
cannot answer "what is this address's balance". Blockbook, built by Trezor, maintains an
address-indexed and xpub-indexed view on top of the chain and answers from its index.

- **Wallet-level queries.** One xpub or output-descriptor call returns the whole wallet —
  derived addresses, balance, and transactions sorted newest-first — instead of many
  per-address calls.
- **Derivation schemes:** BIP44, BIP49, BIP84, and BIP86 (Taproot), so legacy through
  Taproot wallets all read.
- **Paging and filtering** by block-height range for large result sets.

**REST and WebSocket are provisioned separately.** Blockbook exposes the same index through
two interfaces, each its own endpoint with its own URL. Enabling Blockbook (REST) does not
give you Blockbook (WS) — a project that watches an address as well as querying it needs
both. This trips people up constantly; check which one they actually provisioned before
debugging a "missing" subscription.

The shared schema serves many coins, so some fields apply only to specific chains. It does
not apply to account-based chains such as Ethereum.

### ERC-4337 — EVM chains

`geth` and `reth` do not understand UserOperations, so they cannot serve the
account-abstraction methods. GetBlock runs a **bundler as a sidecar** next to the node: it
validates UserOperations, holds them in its own mempool, bundles them, and settles them
on-chain through the EntryPoint contract.

| Method | Purpose |
| --- | --- |
| `eth_sendUserOperation` | Submit a UserOperation to the bundler mempool |
| `eth_estimateUserOperationGas` | Estimate the gas a UserOperation needs |
| `eth_getUserOperationByHash` | Fetch a UserOperation by its hash |
| `eth_getUserOperationReceipt` | Get the receipt for a UserOperation |
| `eth_supportedEntryPoints` | List the EntryPoint contracts the bundler supports |

A UserOperation goes to the **bundler**, not to the chain. Code that sends it like a normal
transaction is wrong. Gasless flows need a paymaster on top of this.

**Reach for it when** the user builds on smart-contract wallets, runs a paymaster or
gas-sponsorship flow, or needs a bundler RPC they do not want to operate.

### Overlay Methods — EVM chains

Replays real chain history through *modified* contract bytecode, so you get the logs a
contract would have emitted if it had carried your code. The chain's inputs stay real; only
the contract logic changes. Nothing is deployed and no transaction is sent. It is
`eth_call`'s `state-override` extended across a range of historical blocks.

- **Block-range `debug`/`trace`** — process history in bulk instead of one request per block.
- **`overlay_getLogs`** — replay a range with modified bytecode and pull logs that never
  existed on the real chain.
- **`overlay_callConstructor`** — see how a contract would have initialized under different
  deployment logic.

**This is not a plugin on a standard node.** It is a separate custom `reth` build (Oregon)
that **replaces** the standard dedicated node; the catalogue lists it as an add-on for
consistency only. Do not describe it to a user as something they can toggle on alongside
their existing node.

**Reach for it when** the user needs events a contract never emitted, reverse-engineers
contract behaviour, or reconstructs history for indexing or audit.

### MEV Protection — EVM chains

Routes transactions through a **private mempool, in partnership with Merkle**, so a
searcher never sees them. Front-running, sandwiching, and back-running all depend on the
bot seeing the transaction while it waits in the public mempool; removing that visibility
removes the attack surface.

The protection lives at the **endpoint layer**. The user selects the MEV-protected endpoint
and sends transactions exactly as before — no application code changes.

Not every transaction needs it. A plain ETH, token, or NFT transfer exposes no arbitrage.
It matters where a transaction moves value a searcher can exploit: DEX swaps, NFT mints,
auctions, lending-protocol activity.

**Be precise in copy.** This reduces exposure to MEV strategies by hiding the transaction.
Do not write it as an absolute guarantee of protection — that is easy to disprove.

### Yellowstone gRPC — Solana

Triton One's Solana Geyser plugin, streaming accounts, transactions, blocks, slots, and
block meta from validators with millisecond latency, protobuf-encoded and filterable by
account key, owner program, or commitment level. Full detail in
[streaming-reference.md](streaming-reference.md).

**Dedicated Solana node only**, and included at no extra cost with it. **gRPC does not work
in browsers** — it is for backend services.

---

## Extra Services for Dedicated Nodes (chain-agnostic)

Nine services, each solving one problem a standard node cannot. All are dedicated-node
only. Solana Shreds is the one chain-specific entry, and the only one also sold standalone.

| Service | It solves | Price/mo |
| --- | --- | --- |
| Advanced Analytics | You cannot see how your node is used | $199 |
| Automatic RPC Failover | Your app breaks when the node degrades | $199 |
| Custom Endpoint URL | Your endpoint URL exposes a random hash | $199 |
| Dedicated Ingress Proxy | Other traffic shares your routing layer | $199 |
| IP Allowlist | Anyone with the key can call the node | $199 |
| Nonstandard Client Support | You need a namespace or client not run by default | $500 |
| Solana Shreds Streaming | Standard feeds report Solana activity too late | On request |
| Unified Multichain Endpoint | You manage one URL per chain | $199 |
| Zero-Hop Node Access | The proxy layer adds latency you cannot afford | $199 |

### Advanced Analytics

A private Grafana workspace that records every request and turns it into time series,
sliced three ways — **by RPC method, by access key, by region**. Three core signals:
request volume, latency as **p50/p95/p99** (percentiles, not an average — an average hides
the tail where the real problems live), and error rate. Per-method shows which calls cost
the most (`debug_traceTransaction`, `eth_getLogs` stand out); per-key shows which client
drives traffic; per-region shows where users connect from.

**It gives visibility, not control.** It does not block or shape traffic — pair it with the
IP Allowlist to act on what it shows. A node with very low, steady volume gains little.

### Automatic RPC Failover

Health-checks the node on an interval and treats it as degraded when it **lags the chain
head by more than a set number of blocks**, its **error rate** crosses a threshold, or its
**latency** crosses a limit. Degraded traffic moves to GetBlock's shared RPC pool and moves
back on recovery. **The endpoint URL never changes**, so nothing reconfigures.

**Insurance, not headroom.** The shared pool has its own rate limits. If steady-state
traffic already exceeds what the node provides, the answer is more dedicated capacity, not
failover. Never sell it as a way to get unlimited capacity on demand.

### Custom Endpoint URL

Serves the node from a domain the user owns — `rpc.yourapp.com` via a CNAME — instead of
the autogenerated address. Authentication moves to a **header such as `x-access-token`**,
so the secret stops travelling inside the URL, where it ends up in server logs, browser
history, and proxy records. The URL also survives token rotation.

This is the **one case where node access is not path-based**. The default rule
(`https://shared.<region>.getblock.io/<TOKEN>/`, no header auth) still holds everywhere
else — see [endpoints-auth-reference.md](endpoints-auth-reference.md).

**Skip it when** the endpoint is internal and no user ever sees it. Setup needs a domain
the user owns plus a DNS change on their side.

### Dedicated Ingress Proxy

A dedicated node isolates the compute, but every request still crosses a **shared ingress
layer** that terminates TLS, checks auth, applies rate limits, and routes. The node is
private; the front door is not. This service gives a proxy fleet serving only that
customer's traffic: no other customer's surge competes at the gateway, added latency stays
predictable, and rate-limit and routing rules become theirs to configure.

**Skip it when** traffic is moderate and the shared gateway keeps up. It isolates the
routing layer — **it does not change the node's compute capacity**.

### IP Allowlist

Restricts the endpoint by source IP. Entries are single addresses or CIDR subnets, IPv4 and
IPv6. Non-matching requests are rejected **at the gateway with `403 Forbidden`**, before
they consume node capacity or quota. **Deny-by-default once populated**: an empty list
behaves normally, but the first entry makes everything else a rejection.

A token authenticates *who* is calling; the allowlist controls *where* from — so a leaked
token alone is no longer enough.

Before configuring: account for **every** trusted network (production, staging, workers,
third-party services calling on the user's behalf), **add your own admin IP first** so you
do not lock yourself out, and cover rotating cloud or office addresses with a CIDR range or
a static-egress gateway.

**It does not fit dynamic-IP clients** — mobile apps and browser dApps call from the end
user's device, so there is no stable list. Use token auth with referrer/origin restrictions
there instead.

### Nonstandard Client Support

Runs what a default node deliberately leaves off: the `debug`, `trace`, `txpool`, or
`admin` namespaces; a specific client version, patched build, or private fork; custom flags
or a custom tracer. The user describes what they need and GetBlock deploys and operates
it — upgrades, monitoring, and incidents included.

**Bespoke operations, not a configuration toggle** — hence $500 rather than $199, and it
needs lead time to prepare and deploy. Do not imply same-day activation.

### Solana Shreds Streaming

Raw block fragments straight from validators over **UDP**, before the block is assembled —
roughly **100–500ms** ahead of a standard commitment-based feed. Two access modes:
**attached to a Solana dedicated node**, or **standalone and credit-based with no node at
all**. Regions: `eu-central-1`, `us-east-1`, `ap-southeast-1`. Full detail in
[streaming-reference.md](streaming-reference.md).

**Pre-execution data only — intent, not outcome.** No success or failure, no balance
changes, no logs, no compute usage; some transactions observed will later fail. UDP may
drop packets, and raw shreds need a decoder. Treat the stream as a signal and confirm
outcomes through a normal feed.

### Unified Multichain Endpoint

Collapses per-chain endpoints into **one URL and one credential**. The target chain is
selected by subdomain, path, or chain-id parameter. Rate limits and the IP allowlist are
set once on the unified endpoint and apply to every chain behind it, so adding a network
stops adding another endpoint and key to rotate and keep in sync.

**Skip it for a single chain.** And flag the trade-off: one shared credential across chains
is convenient, but it **concentrates access** — scope it carefully and rotate on a schedule.

### Zero-Hop Node Access

Removes the gateway and load balancer from the path, connecting the application straight to
the node. Those layers each add a little time and, worse for trading, a little **variance**;
a fixed direct route removes both. Because the same node is always reached, the mempool and
chain-state view stays consistent — for trading, often worth as much as the raw speed. Pair
it with a node in the region closest to the user's systems.

**The direct path is an unprotected one**: it gives up the automatic failover and load
balancing the routing layer provides. Right for a latency-critical workload, wrong for a
normal one.

### The one combination to refuse

**Zero-Hop Node Access and Automatic RPC Failover pull in opposite directions by design** —
one removes the routing layer, the other depends on it. If a user asks for both, say so and
make them choose by workload rather than enabling both.

---

## Endpoints and add-ons

Each add-on gets its own endpoint, created from the node's Endpoints or Add-ons tab. One
node can carry several endpoints across different API interfaces, so a Solana node might
expose JSON-RPC, WebSocket, and Yellowstone gRPC endpoints at once — each with its own
access token. Blockbook REST and Blockbook WS count as two.

## What not to promise

- **No extra service is available on a shared plan.** All nine need a dedicated node.
- **Yellowstone, Shreds, Beacon API, ERC-4337, and Overlay Methods are not shared-plan
  items.** When a shared-plan user asks, the honest answer is that it needs a dedicated
  node — say so rather than looking for a workaround that does not exist.
- **Only `blockbook`, `mevprotected`, and `mevprotectedrelay` can be passed to
  `create_token`.** Everything else is provisioned through the configurator or support.
- **Extra-service prices are preliminary** and stack on top of the node subscription.
